import api,{route} from '@forge/api';
import {kvs} from '@forge/kvs';
import {requireAcaAccess,requireRecordAccess} from '../rules/authorization.js';
import {webObject,summarize,eligible} from './asset-policy.js';
import {scopedQuery} from '../../shared/domain/selection.js';

async function get(jira,path,body=null){
 const r=await jira.requestJira(path,body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{});
 if(!r.ok)throw Error('Jira Assets HTTP '+r.status+'. Check permissions, workspace and AQL.');
 return r.json();
}
async function workspace(jira){
 const p=await get(jira,route`/rest/servicedeskapi/assets/workspace`);
 if(p.values?.length!==1||!p.values[0].workspaceId)throw Error('One accessible Assets workspace is required.');
 return p.values[0].workspaceId;
}
async function query(jira,w,ql){
 const data=await get(jira,route`/jsm/assets/workspace/${w}/v1/object/aql?maxResults=100&includeAttributes=true`,{qlQuery:ql});
 if(!Array.isArray(data.values)||data.isLast===false||data.total>data.values.length)throw Error('Incomplete Assets response. Narrow the selection.');
 return data;
}
export async function inspect(jira,issues,rule){
 if(!issues.length)return [];
 if(issues.some(i=>!rule.projectIds?.map(String).includes(String(i.fields.project?.id))))throw Error('Unexpected Jira project in Assets lookup.');
 const w=await workspace(jira);
 const [catalog,server]=await Promise.all([get(jira,route`/rest/api/3/field`),get(jira,route`/rest/api/3/serverInfo`)]);
 const fieldIds=catalog.filter(f=>/rlabs.*(object|insight)|assets.*object/i.test(f.schema?.custom||'')).map(f=>f.id);
 const native=new Map();
 if(fieldIds.length&&issues.length){
  const result=await get(jira,route`/rest/api/3/search/jql`,{jql:'id in ('+issues.map(i=>{if(!/^\d+$/.test(i.id))throw Error('Invalid issue');return i.id}).join(',')+')',fields:fieldIds,maxResults:50});
  for(const i of result.issues)native.set(i.id,i.fields);
  if(native.size!==issues.length)throw Error('Incomplete Jira field lookup.');
 }
 const links=new Map();
 for(let i=0;i<issues.length;i+=4)await Promise.all(issues.slice(i,i+4).map(async issue=>{
  const ids=new Set();
  for(const fieldId of fieldIds){
   const value=native.get(issue.id)?.[fieldId];
   for(const ref of Array.isArray(value)?value:value?[value]:[]){
    if(!ref?.workspaceId||!ref.objectId)throw Error('Invalid native Assets field value.');
    if(ref.workspaceId!==w||!/^\d+$/.test(ref.objectId))throw Error('Unresolved Assets reference.');
    ids.add(String(ref.objectId));
   }
  }
  const remote=await get(jira,route`/rest/api/3/issue/${issue.key}/remotelink`);
  for(const l of remote){const id=webObject(l.object?.url,new URL(server.baseUrl).origin);if(id)ids.add(id)}
  links.set(issue.key,[...ids]);
 }));
 const ids=[...new Set([...links.values()].flat())];
 if(ids.length>100)throw Error('Narrow to 100 linked assets.');
 if(!ids.length&&rule.assetAql)await get(jira,route`/jsm/assets/workspace/${w}/v1/object/aql?maxResults=1&includeAttributes=false`,{qlQuery:rule.assetAql});
 if(!ids.length)return issues.map(issue=>({issue,assets:[],include:eligible([],rule.assetMode,rule.assetSchema||rule.assetAql)}));
 const base='objectId IN ('+ids.join(',')+')';
 const data=await query(jira,w,base);
 const names=new Map((data.objectTypeAttributes||[]).map(a=>[String(a.id),a.name]));
 const types=[...new Set(data.values.map(o=>o.objectType.id))];
 if(types.length>15)throw Error('Narrow to 15 object types.');
 for(const type of types){
  const attrs=await get(jira,route`/jsm/assets/workspace/${w}/v1/objecttype/${type}/attributes`);
  for(const a of attrs)names.set(String(a.id),a.name);
 }
 const extra=[rule.assetSchema?'objectSchemaId = '+rule.assetSchema:'',rule.assetAql?'('+rule.assetAql+')':''].filter(Boolean);
 const hits=new Set((extra.length?(await query(jira,w,base+' AND '+extra.join(' AND '))):data).values.map(o=>String(o.id)));
 const objects=new Map(data.values.map(o=>[String(o.id),summarize(o,names)]));
 if(ids.some(id=>!objects.has(id)))throw Error('Some linked assets are inaccessible. Check Assets permissions.');
 return issues.map(issue=>{
  const assets=links.get(issue.key).map(id=>({...objects.get(id),matches:hits.has(id)}));
  return {issue,assets,include:eligible(assets,rule.assetMode,extra.length)};
 });
}
export async function assets({payload,context}){
 const access=await requireAcaAccess(context),jira=api.asUser();
 if(payload.op==='readAql'){
  if(!/^[a-f0-9-]{36}$/.test(payload.id))throw Error('Invalid request.');
  return await kvs.get('asset-query:'+access.accountId+':'+payload.id)||null;
 }
 if(payload.op==='schemas'){
  const w=await workspace(jira);
  const data=await get(jira,route`/jsm/assets/workspace/${w}/v1/objectschema/list?maxResults=100`);
  return (data.values||data.objectschemas||[]).map(s=>({id:String(s.id),name:s.name}));
 }
 const project=await get(jira,route`/rest/api/3/project/${String(payload.project)}`);
 const projectIds=[String(project.id)];
 requireRecordAccess(access,{projectIds});
 const assetSchema=String(payload.schema||''),assetAql=String(payload.aql||'').trim();
 if(!/^\d*$/.test(assetSchema)||assetAql.length>1000)throw Error('Invalid Assets filter.');
 const data=await get(jira,route`/rest/api/3/search/jql`,{jql:scopedQuery({projectIds,jql:payload.jql||'ORDER BY updated DESC'}),fields:['project','summary','status','created','resolution','updated'],maxResults:25});
 const rows=await inspect(jira,data.issues,{projectIds,assetSchema,assetAql,assetMode:'inspect'});
 return {more:rows.reduce((n,r)=>n+r.assets.filter(a=>a.matches).length,0)>100||!!data.nextPageToken||data.isLast===false,checked:rows.length,items:rows.flatMap(({issue,assets})=>assets.filter(a=>a.matches).map(a=>({...a,issue:issue.key,summary:issue.fields.summary,status:issue.fields.status?.name,opened:issue.fields.created,resolution:issue.fields.resolution?.name}))).slice(0,100)};
}
async function actor(){
 const me=await get(api.asUser(),route`/rest/api/3/myself`);
 return {accountId:me.accountId};
}
export async function assetAdvisor(input){
 const result=await assets({payload:{project:input.project,jql:input.jql,aql:input.aql},context:await actor()});
 return {...result,items:result.items.slice(0,15),partial:result.more||result.items.length>15};
}

export async function suggestAql(input){
 const account=await actor();
 await requireAcaAccess(account);
 const id=String(input.requestId),aql=String(input.aql||'').trim();
 if(!/^[a-f0-9-]{36}$/.test(id)||!aql||aql.length>1000)throw Error('Invalid suggestion.');
 const jira=api.asUser(),w=await workspace(jira);
 await get(jira,route`/jsm/assets/workspace/${w}/v1/object/aql?maxResults=1&includeAttributes=false`,{qlQuery:aql});
 await kvs.set('asset-query:'+account.accountId+':'+id,aql,{ttl:{unit:'MINUTES',value:5}});
 return {aql};
}
