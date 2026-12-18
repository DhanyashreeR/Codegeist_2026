export function webObject(url,origin){
 try{
  const u=new URL(url);
  if(u.origin===origin)return u.pathname.match(/^\/jira\/assets\/object\/(\d+)\/?$/)?.[1];
 }catch{}
}
export function classify(attributes){
 const labels=Object.entries(attributes).filter(([name])=>/^(status|asset status|operational status|lifecycle|environment|criticality|business criticality)$/i.test(name)).flatMap(([,v])=>v).map(v=>v.trim().toLowerCase());
 if(labels.some(v=>/^(critical|business critical|high|production|prod|active|in service|in use|operational|tier 1)$/.test(v)))return 'Retain';
 if(labels.some(v=>/^(retired|decommissioned|disposed)$/.test(v))&&labels.every(v=>/^(retired|decommissioned|disposed|inactive|offline|low|medium)$/.test(v)))return 'Retired';
 return 'Review';
}
export function eligible(list,mode,filtered){
 if(!mode||mode==='off')return true;
 if(!list.length)return ['inspect','protect'].includes(mode)&&!filtered;
 return list.every(a=>a.matches&&(mode==='inspect'||['protect','retired'].includes(mode)&&a.decision==='Retired'));
}
export function summarize(o,names){
 const fields={};
 for(const a of o.attributes||[]){
  const name=names.get(String(a.objectTypeAttributeId))||a.objectTypeAttribute?.name;
  if(!name||!/^(status|asset status|operational status|lifecycle|environment|criticality|business criticality)$/i.test(name))continue;
  fields[name]=(a.objectAttributeValues||[]).map(v=>String(v.displayValue||v.status?.name||v.value||'').slice(0,100)).filter(Boolean);
 }
 return {id:String(o.id),key:o.objectKey,name:o.label||o.name,type:o.objectType?.name,created:o.created,updated:o.updated,fields,decision:classify(fields)};
}