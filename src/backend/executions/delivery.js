import { timingSafeEqual } from 'node:crypto';
import { kvs, WhereConditions } from '@forge/kvs';
import { getExecution } from './execution-repository.js';
import { requireAcaAccess, requireRecordAccess } from '../rules/authorization.js';

function reply(statusCode, data) {
  return {statusCode, headers:{'Content-Type':['application/json'],'Cache-Control':['no-store']},body:JSON.stringify(data)};
}
function eligible(row, pair) {
  return row && row.status==='Succeeded' && !row.dryRun &&
    Date.parse(row.endedAt)>Date.now()-86400000 &&
    String(row.destination).replaceAll('/','\\').replace(/\\$/,'').toLowerCase()===pair.folder.toLowerCase();
}
async function inspect(id,pair) {
  const row=await getExecution(id);
  if(!eligible(row,pair))return null;
  const info=await kvs.get('vault:zip:'+id);
  if(!info || info.actor!==pair.actor || info.expires<=Date.now())return null;
  return {row,info};
}
export async function deliver(request) {
  if(request.method!=='POST'||!process.env.VAULT_DELIVERY)return reply(403,{});
  const pair=JSON.parse(process.env.VAULT_DELIVERY);
  const header=Object.entries(request.headers||{}).find(([name])=>name.toLowerCase()==='authorization');
  const auth=Buffer.from(String(header?.[1]?.[0]||''));
  const expected=Buffer.from('Bearer '+pair.secret);
  if(!pair.secret||auth.length!==expected.length||!timingSafeEqual(auth,expected))return reply(403,{});
  let body;
  try{body=JSON.parse(request.body);}catch{return reply(400,{});}
  if(body.op==='list'){
    let query=kvs.query().where('key',WhereConditions.beginsWith('aca:execution:')).limit(100);
    if(body.cursor)query=query.cursor(body.cursor);
    const page=await query.getMany();
    const jobs=[];
    for(const {value:row} of page.results){
      if(!eligible(row,pair))continue;
      const id=row.executionId;
      if((await kvs.get('vault:receipt:'+id))?.delivered)continue;
      const item=await inspect(id,pair);
      if(item)jobs.push({id,count:item.info.count,hash:item.info.hash});
    }
    return reply(200,{jobs,cursor:page.nextCursor});
  }
  const {id,index}=body;
  if(!/^[a-f0-9-]{36}$/.test(id))return reply(400,{});
  const item=await inspect(id,pair);
  if(!item)return reply(404,{});
  const {info,row}=item;
  if(body.op==='receipt'){
    if(body.hash!==info.hash)return reply(400,{});
    const delivered=body.delivered===true;
    const name='vault:receipt:'+id;
    if(!(await kvs.get(name))?.delivered){
      await kvs.set(name,{delivered,at:new Date().toISOString()},{ttl:{unit:'DAYS',value:90}});
    }
    return reply(200,{ok:true});
  }
  if(body.op!=='chunk'||!Number.isInteger(index)||index<0||index>=info.count)return reply(400,{});
  requireRecordAccess(await requireAcaAccess({accountId:pair.actor,offline:true}),row);
  const data=await kvs.get('vault:zip:'+id+':'+index);
  return data?reply(200,{data}):reply(404,{});
}