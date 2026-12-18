import api,{route} from '@forge/api';
import {kvs} from '@forge/kvs';
import {createHash,randomUUID} from 'node:crypto';
import {requireAcaAccess,requireRecordAccess,canAccessRecord} from '../rules/authorization.js';
import {listExecutionPage,listExecutionIssueDetails,getExecution} from '../executions/execution-repository.js';
import {scopedQuery} from '../../shared/domain/selection.js';
import {assess,groupFiles,ruleDraft,plain,pageBody} from './insights.js';

async function jira(path,body=undefined){
  const res=await api.asUser().requestJira(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
  if(!res.ok)throw Error('Jira request failed ('+res.status+'). Check access, project and JQL.');
  return res.json();
}

// Derive identity from Jira, never from agent inputs or generated text.
async function identity(){
  const me=await jira(route`/rest/api/3/myself`);
  return requireAcaAccess({accountId:me.accountId});
}
const prefKey=a=>'archiva:ai:days:'+a.accountId;
const draftKey=(a,type)=>'archiva:ai:'+type+':'+a.accountId;
const ttl={ttl:{unit:/** @type {const} */('HOURS'),value:24}};
async function scope(input){
  const access=await identity();
  const code=String(input.project||'').trim();
  if(!/^[a-z0-9_]+$/i.test(code))throw Error('Specify one Jira project key or ID.');
  const project=await jira(route`/rest/api/3/project/${code}`);
  const projectIds=[String(project.id)];
  requireRecordAccess(access,{projectIds});
  return {access,project,projectIds};
}

async function sample(input,knowledge=false){
  const {access,project,projectIds}=await scope(input);
  const days=Number(await kvs.get(prefKey(access))||90);
  const jql=scopedQuery({projectIds,jql:String(input.jql||'ORDER BY updated ASC').trim()});
  const fields=['project','summary','status','updated','comment','issuelinks','parent','subtasks','attachment'];
  if(knowledge)fields.push('description');
  const page=await jira(route`/rest/api/3/search/jql`,{jql,fields,maxResults:knowledge?8:25});
  for(const i of page.issues)if(String(i.fields.project?.id)!==projectIds[0])throw Error('Unexpected project.');
  const rows=page.issues.map(i=>assess(i,days));
  const info={project:project.key,days,sampled:rows.length,more:Boolean(page.nextPageToken||page.isLast===false)};
  return {info,rows,issues:page.issues};
}
export async function readiness(input){
  const {info,rows}=await sample(input);
  return {...info,rows};
}
export async function dependencies(input){
  const {info,rows}=await sample(input);
  return {...info,rows:rows.filter(r=>r.related.length||r.reasons.includes('Incomplete relationship data'))};
}
export async function attachments(input){
  const {info,issues}=await sample(input);
  const files=issues.flatMap(i=>(i.fields.attachment||[]).map(a=>({key:i.key,id:String(a.id),name:a.filename,
    bytes:a.size,type:a.mimeType,inactive:Date.parse(i.fields.updated)<Date.now()-info.days*86400000,
    document:/pdf|document|text|spreadsheet/i.test(a.mimeType)})));
  const sizes=new Map();
  for(const file of files)sizes.set(file.bytes,(sizes.get(file.bytes)||0)+1);
  let budget=3*1024*1024, attempts=0;
  for(const file of files){
    if(sizes.get(file.bytes)<2||file.bytes>budget||attempts>=8||!/^\d+$/.test(file.id))continue;
    budget-=file.bytes;attempts++;
    const response=await api.asUser().requestJira(route`/rest/api/3/attachment/content/${file.id}?redirect=false`);
    if(!response.ok)continue;
    const bytes=Buffer.from(await response.arrayBuffer());
    if(bytes.length===file.bytes)file.hash=createHash('sha256').update(bytes).digest('hex');
  }
  return {...info,totalFiles:files.length,...groupFiles(files)};
}
export async function evidence(input){
  const {info,issues,rows}=await sample(input,true);
  return {...info,issues:issues.map(({fields:f},i)=>({...rows[i],
    description:plain(f.description).slice(0,1200),
    comments:(f.comment?.comments||[]).slice(-4).map(c=>plain(c.body).slice(0,450)),
    documents:(f.attachment||[]).slice(0,10).map(a=>a.filename)}))};
}

async function stage(access,projectIds,type,value){
  const draft={id:randomUUID(),projectIds,value,expires:Date.now()+86400000};
  await kvs.set(draftKey(access,type),draft,ttl);
  return {savedAs:'Private '+type+' draft only',next:'Open Archiva and click Review drafts. No rule or page has been created.'};
}
function suggestionKey(access,id){
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid suggestion request');
  return draftKey(access,'suggestion:'+id);
}
const pendingKey=(access,projectId)=>draftKey(access,'pending-jql:'+projectId);
const suggestionTTL={ttl:{unit:/** @type {const} */('MINUTES'),value:10}};

export async function suggestJql(input){
  const {access,project}=await scope(input);
  const pending=await kvs.get(pendingKey(access,project.id));
  if(!pending || pending.expires<Date.now())throw Error('Start Suggest JQL in the rule wizard first.');
  const jql=String(input.jql||'').trim();
  if(!jql || jql.length>10000)throw Error('Provide a valid JQL query.');
  await jira(route`/rest/api/3/search/jql`,{jql:scopedQuery({projectIds:pending.projectIds,jql}),fields:['project'],maxResults:1});
  await kvs.set(suggestionKey(access,pending.id),jql,suggestionTTL);
  return {jql};
}

export async function generate(input){
  const {access,projectIds,project}=await scope(input);
  const draft=ruleDraft(input,project);
  await jira(route`/rest/api/3/search/jql`,{jql:scopedQuery(draft),fields:['project'],maxResults:1});
  return {...await stage(access,projectIds,'rule',draft),draft};
}
function content(input){
  const title=String(input.title||'').trim(),body=String(input.body||'').trim();
  if(!title||title.length>180||!body||body.length>16000)throw Error('Provide a title up to 180 characters and body up to 16,000 characters.');
  return {title,body};
}
export async function prepare(input){
  const {access,projectIds}=await scope(input);
  return stage(access,projectIds,'knowledge',content(input));
}

async function logs(onlyErrors,limit){
  const access=await identity();
  const rows=[];
  let cursor;
  for(let n=0;n<10;n++){
    const page=await listExecutionPage(cursor);
    for(const r of page.items){
      if(!canAccessRecord(access,r)||onlyErrors&&r.status!=='Failed'&&r.delivery?.delivered!==false)continue;
      rows.push({id:r.executionId,rule:r.ruleName,status:r.status,started:r.startedAt,dryRun:r.dryRun,
        issues:r.issuesArchived,files:r.attachmentsDownloaded,localDelivery:r.delivery?.delivered,
        error:onlyErrors?String(r.error||'').replace(/https?:\/\/\S+/gi,'[URL]').slice(0,350):undefined});
    }
    cursor=page.nextCursor;
    if(!cursor)break;
  }
  return {partial:Boolean(cursor),runs:rows.sort((a,b)=>b.started.localeCompare(a.started)).slice(0,Math.max(1,Math.min(10,Number(limit)||10)))};
}
export const history=input=>logs(false,input?.limit);
export const failures=input=>logs(true,input?.limit);
export async function archive({id}){
  const access=await identity();
  if(!/^[a-f0-9-]{36}$/.test(id))throw Error('Invalid run ID');
  const row=requireRecordAccess(access,await getExecution(id));
  const info=await kvs.get('vault:zip:'+id);
  if(row.status!=='Succeeded'||!info||info.actor!==access.accountId||info.expires<=Date.now())throw Error('Archive unavailable for this account.');
  const details=await listExecutionIssueDetails(id);
  return {name:row.ruleName,issues:details.map(d=>d.issueKey),attachments:row.attachmentsDownloaded,ended:row.endedAt};
}

export async function assistant({context,payload}){
  if(payload.op==='beginSuggestion'){
    const access=await requireAcaAccess(context);
    const projectIds=payload.projectIds.map(String);
    scopedQuery({projectIds,jql:'status is not EMPTY'});
    requireRecordAccess(access,{projectIds});
    const id=randomUUID();
    await kvs.set(pendingKey(access,projectIds[0]),{id,projectIds,expires:Date.now()+600000},suggestionTTL);
    return id;
  }
  if(payload.op==='suggestion'){
    const access=await requireAcaAccess(context);
    const pending=await kvs.get(pendingKey(access,payload.projectIds[0]));
    if(!pending||pending.id!==payload.id||pending.expires<Date.now())throw Error('Suggestion expired or replaced.');
    return await kvs.get(suggestionKey(access,payload.id))||null;
  }
  if(payload.op==='analyze')return readiness(payload);
  if(payload.op==='files')return attachments(payload);
  if(payload.op==='ruleDraft')return generate({project:payload.project,jql:payload.jql});
  if(payload.op==='evidenceDraft'){
    const data=await evidence(payload);
    if(!data.issues.length||data.more)throw Error('Select one to eight visible issues.');
    const body=data.issues.map(r=>[
      '## '+r.key+' — '+r.summary,
      r.description,
      ...r.comments.map(c=>'Comment: '+c),
      r.related.length?'Related: '+r.related.join(', '):'',
      r.documents.length?'Attachments: '+r.documents.join(', '):''
    ].filter(Boolean).join('\n')).join('\n\n');
    if(body.length>16000)throw Error('This handover is too long. Select fewer issues.');
    return prepare({project:payload.project,title:data.project+' handover · '+data.issues[0].key,body});
  }
  const access=await requireAcaAccess(context);
  if(payload.op==='days'){
    if(payload.value!==undefined){
      if(!Number.isInteger(payload.value)||payload.value<1||payload.value>3650)throw Error('Choose 1–3650 days.');
      await kvs.set(prefKey(access),payload.value);
    }
    return await kvs.get(prefKey(access))||90;
  }
  const drafts={};
  for(const type of ['rule','knowledge']){
    const d=await kvs.get(draftKey(access,type));
    if(d&&d.expires>Date.now()&&canAccessRecord(access,d))drafts[type]=d;
  }
  if(payload.op==='drafts')return drafts;
  if(payload.op==='publish'){
    if(payload.confirmed!==true||!drafts.knowledge||drafts.knowledge.id!==payload.id)throw Error('Refresh and confirm the current draft.');
    const {title,body}=content(payload);
    const spaceId=String(payload.spaceId||'').trim();
    if(!/^\d+$/.test(spaceId))throw Error('Enter a numeric space ID.');
    const lock='archiva:published:'+payload.id;
    await kvs.set(lock,true,{...ttl,keyPolicy:'FAIL_IF_EXISTS'});
    const res=await api.asUser().requestConfluence(route`/wiki/api/v2/pages`,{
      method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({spaceId,status:'current',title,body:{representation:'storage',value:pageBody(body)}})
    });
    if(!res.ok){
      if(res.status<500)await kvs.delete(lock);
      throw Error('Confluence returned '+res.status+'. Check the space ID, page title and your access.');
    }
    const page=await res.json();
    try{
      await kvs.set('archiva:rescue-page:'+page.id,{pageId:String(page.id),projectIds:drafts.knowledge.projectIds});
    }catch{console.warn('Knowledge Rescue page created but search registration failed.')}
    return {pageId:page.id};
  }
  throw Error('Invalid operation.');
}

import {WhereConditions} from '@forge/kvs';
import {answer,readArchive,evidence as archiveEvidence} from './archive-search.js';

async function knowledgeFor(access){
 const pages=[];
 const draft=await kvs.get(draftKey(access,'knowledge'));
 if(draft&&draft.expires>Date.now()&&canAccessRecord(access,draft))
  pages.push({source:'private draft',title:draft.value.title,text:draft.value.body,date:new Date(draft.expires-86400000).toISOString()});
 const list=await kvs.query().where('key',WhereConditions.beginsWith('archiva:rescue-page:')).limit(20).getMany();
 await Promise.all(list.results.map(async ({value:p})=>{
  if(!canAccessRecord(access,p)||!/^\d+$/.test(p.pageId))return;
  try{
   const res=await api.asUser().requestConfluence(route`/wiki/api/v2/pages/${p.pageId}?body-format=storage`);
   if(!res.ok)return;
   const page=await res.json();
   if(page.status!=='current'||String(page.id)!==p.pageId)return;
   pages.push({source:'Confluence',pageId:p.pageId,title:page.title,date:page.createdAt,text:String(page.body?.storage?.value||'').replace(/<[^>]*>/g,' ').slice(0,20000)});
  }catch{/* permission changes and unavailable pages are excluded */}
 }));
 return pages;
}

async function ownedIndex(id,info){
 const parts=[];
 for(let i=0;i<info.count;i+=8){
  const chunk=await Promise.all(Array.from({length:Math.min(8,info.count-i)},(_,j)=>kvs.get('vault:zip:'+id+':'+(i+j))));
  for(const data of chunk)parts.push(Buffer.from(data,'base64'));
 }
 return readArchive(Buffer.concat(parts),info.hash);
}

export async function searchArchives(input={}){
 const access=await identity();
 const days=Number(await kvs.get(prefKey(access)))||90;
 const pages=input.mode==='duplicates'||input.mode==='risk'?[]:await knowledgeFor(access);
 const runs=[];
 let cursor;
 for(let i=0;i<5;i++){
  const page=await listExecutionPage(cursor);
  runs.push(...page.items.filter(r=>r.status==='Succeeded'&&!r.dryRun&&r.issuesArchived>0&&canAccessRecord(access,r)&&(!input.run||input.run===r.executionId)));
  cursor=page.nextCursor;
  if(!cursor)break;
 }
 runs.sort((a,b)=>b.endedAt.localeCompare(a.endedAt));
 const refs=new Map(),snapshots=new Map();
 let verified=0,partial=Boolean(cursor)||runs.length>10;
 for(const run of runs.slice(0,10)){
  const id=run.executionId;
  const info=await kvs.get('vault:zip:'+id);
  if(info&&info.expires>Date.now()&&info.actor!==access.accountId)continue;
  const details=await listExecutionIssueDetails(id);
  const fresh=details.filter(d=>/^[A-Z][A-Z0-9_]*-\d+$/.test(d.issueKey)&&!refs.has(d.issueKey));
  if(!fresh.length)continue;
  let index;
  if(info?.actor===access.accountId&&info.expires>Date.now()&&verified<3){
   try{index=await ownedIndex(id,info);verified++}catch{partial=true;continue}
  }
  if(!index&&input.mode==='duplicates'){partial=true;continue}
  for(const d of fresh){
   if(refs.size>=50){partial=true;break}
   refs.set(d.issueKey,{projects:run.projectIds,id,date:run.endedAt});
   if(index?.has(d.issueKey))snapshots.set(d.issueKey,index.get(d.issueKey));
  }
  if(refs.size>=50){partial=true;break}
 }
 const rows=[];
 if(refs.size){
  const result=await jira(route`/rest/api/3/search/jql`,{jql:'key in ('+[...refs.keys()].join(',')+')',fields:['project','summary','description','status','resolution','resolutiondate','attachment','comment','updated','issuelinks','parent','subtasks'],maxResults:50});
  partial=partial||Boolean(result.nextPageToken);
  for(const issue of result.issues){
   const row=archiveEvidence(issue,refs.get(issue.key),snapshots.get(issue.key),days);
   if(row)rows.push(row);
  }
 }
 return {asOf:new Date().toISOString(),visibleIssues:rows.length,verifiedPackages:verified,partial,days,
 limits:'Sample of 10 successful runs, latest match per key, up to 3 owned ZIPs, 50 visible issues, visible comment excerpts, first 20 linked pages and own draft. Dates describe resolution, comment or page creation, not implementation. Risk is live. Duplicates use SHA-256 of exported bytes only.',
 ...answer(rows,pages,input)};
}
