import {unzipSync,strFromU8} from 'fflate';
import {createHash} from 'node:crypto';
import {plain,assess} from './insights.js';

export const sha=data=>createHash('sha256').update(data).digest('hex');

export function readArchive(bytes,expected){
 if(sha(bytes)!==expected)throw Error('Archive checksum failed');
 const files=unzipSync(bytes),index=new Map();
 for(const [path,value] of Object.entries(files)){
  if(!path.endsWith('/issue.json'))continue;
  const issue=JSON.parse(strFromU8(value));
  if(path!==issue.key+'/issue.json')continue;
  index.set(issue.key,{issue,files:new Map()});
 }
 for(const [path,value] of Object.entries(files)){
  const match=path.match(/^([^/]+)\/attachments\/(\d+)-/);
  if(match)index.get(match[1])?.files.set(match[2],sha(value));
 }
 return index;
}

export function evidence(current,ref,archived,days){
 const {key,fields:f}=current;
 if(!ref||!ref.projects.map(String).includes(String(f.project.id)))return null;
 const a=archived?.issue;
 if(a&&(!a.id||String(a.id)!==String(current.id)||a.key!==key))return null;
 const visible=f.comment?.comments||[];
 const comments=a?(a.comments||[]).filter(c=>visible.some(v=>v.id===c.id&&v.updated===c.updated)):visible;
 const fields=a?.fields||f;
 const files=(f.attachment||[]).filter(x=>archived?.files.has(String(x.id))).map(x=>({id:x.id,name:x.filename,key,hash:archived.files.get(String(x.id))}));
 return {key,run:ref.id,archivedAt:ref.date,source:a?'verified ZIP':'current Jira for archive record',
 summary:fields.summary,status:fields.status?.name,resolution:fields.resolution?.name,resolved:fields.resolutiondate,
 description:plain(fields.description),comments:comments.slice(-5).map(c=>({date:c.created,text:plain(c.body).slice(0,400)})),
 files,liveRisk:assess(current,days)};
}

export function answer(rows,knowledge,input){
 const mode=input.mode||'search';
 const terms=String(input.keywords||'').toLowerCase().split(/\s+/).filter(Boolean).slice(0,8);
 const year=String(input.year||'');
 if(year&&!/^\d{4}$/.test(year))throw Error('Use a four-digit year');
 const match=text=>!terms.length||terms.some(t=>text.toLowerCase().includes(t));
 const dated=date=>!year||String(date||'').startsWith(year+'-');
 const groups=new Map(),issues=[];
 for(const r of rows){
  if(mode==='duplicates'){
   if(dated(r.archivedAt))for(const f of r.files){
    if(!groups.has(f.hash))groups.set(f.hash,new Map());
    groups.get(f.hash).set(f.id,{key:r.key,name:f.name,run:r.run});
   }
   continue;
  }
  if(mode==='risk'&&r.liveRisk.decision==='Ready')continue;
  const comments=r.comments.filter(c=>dated(c.date));
  if(year&&!dated(r.resolved)&&!comments.length)continue;
  const body=[r.key,r.summary,r.description,r.resolution,...comments.map(c=>c.text),...r.files.map(f=>f.name)].join(' ');
  if(!match(body))continue;
  const pos=terms.map(t=>r.description.toLowerCase().indexOf(t)).find(n=>n>=0)||0;
  const start=Math.max(0,pos-100);
  const {files,liveRisk,...rest}=r;
  issues.push({...rest,description:r.description.slice(start,start+450),comments:comments.filter(c=>match(c.text)).slice(-2),liveRisk:mode==='risk'?liveRisk:undefined});
 }
 const duplicates=[...groups.values()].filter(g=>g.size>1&&[...g.values()].some(f=>match(f.name+' '+f.key))).map(g=>[...g.values()].slice(0,6));
 const pages=mode==='search'?knowledge.filter(p=>dated(p.date)&&match(p.title+' '+p.text)).map(p=>{
  const pos=terms.map(t=>p.text.toLowerCase().indexOf(t)).find(n=>n>=0)||0;
  return {...p,text:p.text.slice(Math.max(0,pos-120),pos+480)};
 }):[];
 return {issues:issues.slice(0,5),duplicates:duplicates.slice(0,5),knowledge:pages.slice(0,3),truncated:issues.length>5||duplicates.length>5||pages.length>3};
}