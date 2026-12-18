import {newRule,validateRule} from '../../shared/domain/rules.js';

export function assess({key,fields:f},days,now=Date.now()){
  const cutoff=now-days*86400000;
  const linked=(f.issuelinks||[]).map(l=>l.inwardIssue||l.outwardIssue);
  const related=[...linked,...(f.parent?[f.parent]:[]),...(f.subtasks||[])];
  const category=i=>i?.fields?.status?.statusCategory?.key;
  const active=related.filter(i=>category(i)&&category(i)!=='done').map(i=>i.key);
  const reasons=[];
  if(f.status?.statusCategory?.key!=='done')reasons.push('Completion not confirmed');
  if(!(Date.parse(f.updated)<cutoff))reasons.push('Recent or unknown update');
  if(!Array.isArray(f.issuelinks)||!Array.isArray(f.subtasks)||related.some(i=>!category(i)))reasons.push('Incomplete relationship data');
  if(!f.comment||f.comment.total>f.comment.comments?.length)reasons.push('Incomplete comments');
  if(f.comment?.comments?.some(c=>Date.parse(c.updated||c.created)>=cutoff))reasons.push('Recent discussion');
  if(!Array.isArray(f.attachment))reasons.push('Attachment data unavailable');
  if(f.attachment?.some(a=>a.size>=10485760))reasons.push('Attachment reaches ZIP limit');
  if(active.length)reasons.unshift('Active work: '+active.join(', '));
  return {key,summary:f.summary,status:f.status?.name,updated:f.updated,files:f.attachment?.length,
    related:related.map(i=>i?.key).filter(Boolean),active,reasons,
    decision:active.length?'Retain':reasons.length?'Review':'Ready'};
}

export function ruleDraft(input,project){
  const draft={...newRule(),name:String(input.name||project.name+' archive').trim(),
    description:'Draft for '+project.key,projectIds:[String(project.id)],selection:'jql',
    jql:String(input.jql||'').trim(),exportPath:'zip',enabled:false,
    attachmentHandling:input.attachments===false?'skip':'export',
    exportIssueHistory:input.history===true,frequency:input.frequency||'daily',
    time:input.time||'10:00',timezone:input.timezone||'Asia/Kolkata',
    weekdays:String(input.weekdays??'').split(',').filter(s=>s.trim()).map(Number),
    monthDay:Number(input.monthDay||1)};
  const errors=validateRule(draft);
  if(Object.keys(errors).length)throw Error(String(Object.values(errors)[0]));
  return draft;
}

export function plain(node){
  if(!node)return '';
  if(typeof node==='string')return node;
  if(node.type==='text')return node.text||'';
  return (node.content||[]).map(plain).join(' ');
}

export function groupFiles(files){
  const groups=field=>{
    const buckets=new Map();
    for(const f of files){
      const value=f[field];
      if(!value)continue;
      if(!buckets.has(value))buckets.set(value,[]);
      buckets.get(value).push({key:f.key,name:f.name,id:f.id});
    }
    return [...buckets.values()].filter(g=>g.length>1);
  };
  return {largest:[...files].sort((a,b)=>b.bytes-a.bytes).slice(0,10),
    repeatedNames:groups('name').slice(0,10),verifiedDuplicates:groups('hash'),hashed:files.filter(f=>f.hash).length};
}

export function pageBody(text){
  const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
  return text.split(/\r?\n/).filter(s=>s.trim()).map(s=>s.startsWith('## ')?'<h2>'+escape(s.slice(3))+'</h2>':'<p>'+escape(s)+'</p>').join('');
}
