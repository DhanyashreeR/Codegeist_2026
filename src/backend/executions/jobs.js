import api,{route,fetch} from '@forge/api';
import {kvs} from '@forge/kvs';
import {Queue} from '@forge/events';
import {createHash,randomUUID} from 'node:crypto';
import {getConfiguration} from '../configuration/configuration-repository.js';
import {getRule,listRulePage} from '../rules/rule-repository.js';
import {requireAcaAccess,requireRecordAccess,requireSiteAdmin} from '../rules/authorization.js';
import {requestRuleRun} from '../rules/rule-service.js';
import {consumeManualRun} from '../rules/worker-rule-service.js';
import {recordExecution} from './execution-service.js';
import {getExecution} from './execution-repository.js';
import {buildSnapshot,scopedQuery,scheduleSlot,MAX_ITEMS} from './snapshot.js';

const queue=new Queue({key:'vault-queue'});
const ttl={ttl:{unit:/** @type {const} */('HOURS'),value:24}};
const hookKey='vault:automation';
const digest=data=>createHash('sha256').update(data).digest('hex');
const key=id=>'vault:zip:'+id;
const stamp=()=>new Date().toISOString();
async function checked(resp,label){
  if(!resp.ok) throw Error(label+' HTTP '+resp.status+'. Check access, scopes and query.');
  return resp;
}
export async function automation({payload,context}){
  await requireSiteAdmin(context);
  if(payload.remove) await kvs.deleteSecret(hookKey);
  if(payload.url){
    if(!/^https:\/\/(?:automation\.atlassian\.com\/pro\/hooks\/|api\.private\.atlassian\.com\/automation\/webhook\/jira\/)[\w/-]+$/.test(payload.url) || !payload.secret?.trim()) throw Error('Use the Jira Automation incoming webhook URL and secret.');
    await kvs.setSecret(hookKey,{url:payload.url,secret:payload.secret.trim()});
  }
  return Boolean(await kvs.getSecret(hookKey));
}
async function notify(rule,id,error){
  try{
    const config=await getConfiguration();
    const recipients=config?.errorMailRecipients;
    if(!recipients?.length)return 'No recipients configured';
    const hook=await kvs.getSecret(hookKey);
    if(!hook)return 'Configure the Automation webhook';
    const response=await fetch(hook.url,{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','X-Automation-Webhook-Token':hook.secret},
      body:JSON.stringify({eventType:'ACA_EXECUTION_FAILED',executionId:id,ruleId:rule.ruleId,ruleName:rule.name,error,recipients,recipientsCsv:recipients.join(', ')})});
    return response.ok?'Accepted by Automation. Check its audit log for delivery.':'Webhook HTTP '+response.status;
  }catch{return 'Webhook submission failed';}
}
async function release(job){
  if(job.requestId) await consumeManualRun({ruleId:job.ruleId,requestId:job.requestId});
}
async function fail(job,rule,error){
  const text=String(error?.message||error).slice(0,480);
  console.error('Archive failed',job.base.executionId,text);
  await recordExecution({...job.base,status:'Failed',endedAt:stamp(),errors:1,error:text,notification:await notify(rule,job.base.executionId,text)});
}
async function enqueue(rule,request=undefined){
  const ruleId=rule.ruleId??rule.id;
  if(request){
    const lock='vault:request:'+ruleId+':'+request.id;
    try{await kvs.set(lock,true,{...ttl,keyPolicy:'FAIL_IF_EXISTS'});}
    catch(error){if(await kvs.get(lock))return;throw error;}
  }
  const base={executionId:randomUUID(),ruleId,startedAt:stamp(),dryRun:!!request?.dryRun,destination:rule.exportPath};
  const job={base,ruleId,requestId:request?.id||'',actor:request?.requestedBy||rule.createdBy,revision:rule.revision};
  try{
    await recordExecution({...base,status:'Running'});
    console.info('Queuing archive',base.executionId,base.dryRun);
    await queue.push({body:job,concurrency:{key:'vault-'+ruleId,limit:1}});
  }catch(e){
    try{await fail(job,rule,Error('Could not queue Forge job. Retry the run.'));}finally{await release(job);}
    throw e;
  }
}
export async function start({payload,context}){
  const result=await requestRuleRun(payload,context);
  await enqueue(result.rule,result.rule.manualRunRequest);
  return result;
}
export async function tick(){
  let cursor;
  do{
    const page=await listRulePage(cursor);
    for(const rule of page.items){
      if(!rule.enabled)continue;
      if(rule.manualRunRequest){
        const request=rule.manualRunRequest;
        if(Date.now()-Date.parse(request.requestedAt)>30000)await enqueue(rule,request);
        continue;
      }
      const slot=scheduleSlot(rule,new Date());
      if(!slot)continue;
      const lock='vault:slot:'+rule.ruleId+':'+slot;
      if(await kvs.get(lock))continue;
      try{await kvs.set(lock,true,{...ttl,keyPolicy:'FAIL_IF_EXISTS'});}catch(e){if(await kvs.get(lock))continue;throw e;}
      await enqueue(rule);
    }
    cursor=page.nextCursor;
  }while(cursor);
}
import {inspect} from '../assets/service.js';
async function readIssues(jira,rule){
  const issues=[];
  let nextPageToken;
  do{
    const response=await jira.requestJira(route`/rest/api/3/search/jql`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      jql:scopedQuery(rule),fields:['project','summary','description','created','updated','status','resolution','resolutiondate','issuetype','labels','issuelinks','attachment','assignee','reporter','priority',...(rule.metadataField?[rule.metadataField]:[])],maxResults:MAX_ITEMS+1,nextPageToken
    })});
    const page=await (await checked(response,'Jira search')).json();
    issues.push(...page.issues);
    if(issues.length>MAX_ITEMS)throw Error('More than 50 issues. Narrow the rule before running.');
    nextPageToken=page.nextPageToken;
  }while(nextPageToken);
  return issues;
}
async function collect(jira,key,history){
  const values=[];
  for(let startAt=0;startAt<1000;){
    const path=history?route`/rest/api/3/issue/${key}/changelog?startAt=${startAt}&maxResults=100`:route`/rest/api/3/issue/${key}/comment?startAt=${startAt}&maxResults=100`;
    const page=await (await checked(await jira.requestJira(path),'Issue details')).json();
    const rows=history?page.values:page.comments;
    values.push(...rows);
    startAt+=rows.length;
    if(startAt>=page.total||page.isLast)return values;
    if(!rows.length)break;
  }
  throw Error('Issue detail pagination exceeded the safe limit.');
}
export async function consume({body:job}){
  const {base,ruleId,actor}=job;
  const id=base.executionId;
  const previous=await getExecution(id);
  const rule=await getRule(ruleId);
  if(!previous)throw Error('Execution is not yet visible.');
  if(previous.status!=='Running'){
    if(rule?.manualRunRequest?.id===job.requestId)await release(job);
    return;
  }
  try{
    if(!rule?.enabled||rule.deletedAt||rule.revision!==job.revision)throw Error('Rule changed or disabled. Retry using the latest rule.');
    const config=await getConfiguration();
    if(job.requestId && (!config?.manualRuleExecutionEnabled || (base.dryRun&&!config.dryRunExecutionEnabled)))throw Error('Execution disabled by administrator.');
    if(!actor)throw Error('Rule owner is missing.');
    requireRecordAccess(await requireAcaAccess({accountId:actor,offline:true}),rule);
    const jira=api.asUser(actor);
    const found=await readIssues(jira,rule);
    let issues=found;
    if(rule.assetMode&&rule.assetMode!=='off'){
      const rows=await inspect(jira,found,rule);
      issues=rows.filter(r=>r.include).map(({issue,assets})=>{
        if(rule.assetMetadata)issue.archivaAssets=assets;
        return issue;
      });
    }
    const snapshot=await buildSnapshot(rule,issues,base.dryRun,async aid=>{
      const r=await checked(await jira.requestJira(route`/rest/api/3/attachment/content/${aid}?redirect=false`),'Attachment');
      return new Uint8Array(await r.arrayBuffer());
    },async issue=>{
      issue.comments=await collect(jira,issue.key,false);
      if(rule.exportIssueHistory)issue.history=await collect(jira,issue.key,true);
    });
    const {zip,attachmentsDownloaded,issueDetails}=snapshot;
    if(zip){
      const buf=Buffer.from(zip);
      let count=0;
      for(let i=0;i<buf.length;i+=150000){
        await kvs.set(key(id)+':'+count++,buf.subarray(i,i+150000).toString('base64'),ttl);
      }
      await kvs.set(key(id),{actor,count,hash:digest(buf),expires:Date.now()+86400000},ttl);
    }
    await recordExecution({...base,status:'Succeeded',endedAt:stamp(),issuesFound:found.length,issuesSkipped:found.length-issues.length,issuesProcessed:issues.length,issuesArchived:zip?issues.length:0,attachmentsDownloaded,issueDetails,packageLocation:zip?'Forge ZIP • 24 hours':''});
    console.info('Archive completed',id,issues.length,attachmentsDownloaded,zip?.length||0);
  }catch(e){
    await fail(job,rule||{ruleId},e);
  }finally{await release(job);}
}
export async function artifact({payload,context}){
  const {id,index,pageId}=payload;
  const access=await requireAcaAccess(context);
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid archive.');
  const record=requireRecordAccess(access,await getExecution(id));
  const info=await kvs.get(key(id));
  if(!info||info.expires<Date.now()||record.status!=='Succeeded')throw Error('Archive expired or unavailable. Run again.');
  if(access.accountId!==info.actor)throw Error('Only the user who ran this archive can retrieve it.');
  if(pageId){
    if(!/^\d+$/.test(pageId))throw Error('Enter a numeric Confluence page ID.');
    const buffers=[];
    for(let i=0;i<info.count;i++)buffers.push(Buffer.from(await kvs.get(key(id)+':'+i),'base64'));
    const buf=Buffer.concat(buffers);
    if(digest(buf)!==info.hash)throw Error('Archive verification failed.');
    const boundary='vault'+randomUUID();
    const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="file"; filename="ArchiveVault-'+id+'.zip"\r\nContent-Type: application/zip\r\n\r\n'),buf,Buffer.from('\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="minorEdit"\r\n\r\ntrue\r\n--'+boundary+'--\r\n')]);
    const resp=await api.asUser().requestConfluence(route`/wiki/rest/api/content/${pageId}/child/attachment`,{method:'PUT',headers:{'X-Atlassian-Token':'nocheck','Content-Type':'multipart/form-data; boundary='+boundary},body:new Uint8Array(body).buffer});
    if(!resp.ok){
      const detail=await resp.json().catch(()=>null);
      const reason=String(detail?.message||detail?.errors?.[0]?.message||resp.statusText||'Check page access and attachment restrictions.').slice(0,300);
      throw Error('Confluence page '+pageId+' upload HTTP '+resp.status+' — '+reason);
    }
    const receipt=await resp.json().catch(()=>null);
    const filename='ArchiveVault-'+id+'.zip';
    const items=Array.isArray(receipt?.results)?receipt.results:[receipt];
    const file=items.find(item=>item?.id && item.title===filename && item.type==='attachment');
    if(!file || (file.container?.id!=null && String(file.container.id)!==String(pageId)) ||
       (file.extensions?.fileSize!=null && Number(file.extensions.fileSize)!==buf.length)){
      throw Error('Confluence did not confirm the expected ZIP. Check page attachments before retrying.');
    }
    return {published:true,filename,attachmentId:String(file.id),pageId:String(pageId)};
  }
  if(index===undefined)return {count:info.count,hash:info.hash};
  if(!Number.isInteger(index)||index<0||index>=info.count)throw Error('Invalid chunk.');
  return kvs.get(key(id)+':'+index);
}