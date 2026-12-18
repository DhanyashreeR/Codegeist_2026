import React,{useEffect,useState} from 'react';
import {invoke,rovo} from '@forge/bridge';
import '../styles/assistant.css';

const request=payload=>/** @type {Promise<any>} */(invoke('archiva:assistant',payload));
const prompts={
 assets:'Use Inspect linked assets to help me review asset dependencies and archive risks. Ask for a project.',
 overview:'Which Jira issues should I review before archiving?',
 rules:'Help me draft an archive rule. Ask for my Jira project key, criteria and schedule.',
 attachments:'Find large files and verified duplicates in my Jira project.',
 explorer:'List my recent exports and summarize an available archive manifest.',
 favorites:'Help me inspect an archive by its execution ID.',
 process:'Explain my latest archive failure and suggest next steps.',
 audit:'Review my recent export activity.',
 configuration:'Explain how to choose an inactivity threshold for archive readiness.'
};
let availability;
function checkRovo(){
  if(!availability){
    availability=Promise.resolve().then(()=>rovo.isEnabled()).catch(()=>false);
  }
  return availability;
}

export function Ask({prompt,label='Ask Archiva',fallback=undefined}){
 const [enabled,show]=useState(false);
 const [error,set]=useState('');
 useEffect(()=>{
   let live=true;
   checkRovo().then(value=>{if(live)show(value===true)});
   return ()=>{live=false};
 },[]);
 if(!enabled)return null;
 async function launch(){
   set('');
   try{
     await rovo.open({type:'forge',agentKey:'archiva-ai',agentName:'Archiva AI',prompt});
   }catch{
     if(fallback){show(false);fallback();return}
     set('Could not open Archiva AI. Try the Rovo agent directory.');
   }
 }
 return <span className="ai-launch"><button type="button" onClick={launch}>✦ {label}</button>
  {error&&<small role="alert">{error}</small>}</span>
}

export function Assistant({page,editing,onReview}){
 const [question,ask]=useState('');
 const searching=!editing&&['explorer','attachments','favorites'].includes(page);
 const [drafts,set]=useState(null),[msg,status]=useState(''),[busy,wait]=useState(false);
 const [days,change]=useState('');
 useEffect(()=>{if(page==='configuration')request({op:'days'}).then(n=>change(String(n))).catch(e=>status(e.message))},[page]);
 async function review(){
   wait(true);status('');
   try{
    const d=await request({op:'drafts'});
    if(!d.rule&&!d.knowledge)status('No drafts available.');
    set(d);
   }catch(e){status(e.message)}finally{wait(false)}
 }
 return <>
 <div className="ai-top">
  {page==='configuration'&&days!==''&&<form onSubmit={async e=>{e.preventDefault();try{await request({op:'days',value:Number(days)});status('Preference saved.')}catch(err){status(err.message)}}}>
   <label>My inactivity threshold <input type="number" min="1" max="3650" required value={days} onChange={e=>change(e.target.value)}/> days</label> <button>Save</button>
  </form>}
  <span role="status">{msg}</span>
  {!editing&&<button disabled={busy} onClick={review}>{busy?'Checking…':'Review drafts'}</button>}
  {searching&&<input aria-label="Archive question" placeholder="Ask about archived work…" style={{width:'min(320px, 80vw)',padding:8,border:'1px solid #998DD9',borderRadius:6}} maxLength={500} value={question} onChange={e=>ask(e.target.value)}/>}
  <Ask prompt={searching?'Use Search archive evidence and cite sources. '+(question.trim()||(page==='attachments'?'Which archived attachments are duplicates?':'Summarize archived work and preserved knowledge.')):editing?'Help refine my archive rule. Ask for the project and selection.':prompts[page]}/>
 </div>
 {!editing&&(drafts?.rule||drafts?.knowledge)&&<section className="ai-panel">
  <button className="ai-close" aria-label="Close drafts" onClick={()=>set(null)}>×</button>
  {drafts.rule&&<div><strong>{drafts.rule.value.name}</strong> <button className="button" onClick={()=>{onReview(drafts.rule.value);set(null)}}>Review rule</button></div>}
  {drafts.knowledge&&<Knowledge key={drafts.knowledge.id} draft={drafts.knowledge}/>}
 </section>}
 </>
}

function Knowledge({draft}){
 const [title,rename]=useState(draft.value.title),[body,edit]=useState(draft.value.body);
 const [msg,status]=useState('');
 const [space,setSpace]=useState(''),[approved,approve]=useState(false),[busy,wait]=useState(false),[sent,done]=useState(false);
 useEffect(()=>approve(false),[title,body,space]);
 async function publish(){
   wait(true);status('');
   try{
    const result=await request({op:'publish',id:draft.id,title,body,spaceId:space,confirmed:approved});
    done(true);status('Published Confluence page '+result.pageId+'.');
   }catch(e){status(e.message||'Check Confluence before retrying.')}finally{wait(false)}
 }
 return <div className="ai-knowledge">
  <h3>Knowledge Rescue</h3>
  <input aria-label="Page title" value={title} onChange={e=>rename(e.target.value)}/>
  <textarea aria-label="Page draft" rows={10} value={body} onChange={e=>edit(e.target.value)}/>
  <button className="button" onClick={async()=>{try{await navigator.clipboard.writeText(title+'\n\n'+body);status('Copied.')}catch{status('Select the text and copy it manually.')}}}>Copy draft</button>
  {!sent&&<>
   <input inputMode="numeric" aria-label="Confluence space ID" placeholder="Confluence space ID" value={space} onChange={e=>setSpace(e.target.value)}/>
   <label><input type="checkbox" checked={approved} onChange={e=>approve(e.target.checked)}/> I reviewed the text and the audience of this Confluence space.</label>
   <button disabled={!approved||busy||!/^\d+$/.test(space)} onClick={publish}>{busy?'Publishing…':'Publish page'}</button>
  </>}
  <span role="status">{msg}</span>
 </div>
}

export function Intelligence({catalog}){
 const [key,select]=useState(''),[data,set]=useState(null),[busy,wait]=useState(false),[error,warn]=useState('');
 async function analyze(){
  wait(true);warn('');set(null);
  try{set(await request({op:'analyze',project:key}))}catch(e){warn(e.message)}finally{wait(false)}
 }
 return <section className="ai-panel ai-analysis">
   <div className="ai-row"><h2>Archive intelligence</h2>
    <select aria-label="Analyze project" value={key} disabled={busy} onChange={e=>{select(e.target.value);set(null);warn('')}}>
    <option value="">Choose project</option>{catalog.projects.map(p=><option key={p.id} value={p.key}>{p.name}</option>)}</select>
    <button className="button" disabled={!key||busy} onClick={analyze}>{busy?'Analyzing…':'Analyze'}</button>
    <Ask fallback={key ? analyze : undefined} label="Analyze with Rovo" prompt={'Assess archive readiness and active dependencies '+(key?'in project '+key:'for a project I specify')+'. Give reasons and issue keys.'}/>
   </div>
   {error&&<p role="alert">{error}</p>}
   {data&&<>
    <div className="ai-row">{['Ready','Review','Retain'].map(d=><b key={d} data-rank={d}>{d} · {data.rows.filter(r=>r.decision===d).length}</b>)}
    <small>{data.more?'First ':''}{data.sampled} visible issues · {data.days} days inactive</small></div>
    <Tools rows={data.rows} project={key}/>
    <Ask label="Rescue knowledge" prompt={'Read evidence from '+key+' for a Knowledge Rescue draft. Ask me which issues to include, cite keys, and prepare a private draft for review.'}/>
   </>}
 </section>
}

function Tools({rows,project}){
 const [keys,select]=useState([]);
 const [report,set]=useState(null),[busy,wait]=useState(false),[message,status]=useState('');
 const jql=keys.length?'key in ('+keys.join(', ')+')':'';
 async function run(op){
  wait(true);status('');set(null);
  try{
    const output=await request({op,project,jql});
    if(op==='files')set(output);
    else status('Draft ready. Select Review drafts at the top of Archiva.');
  }catch(e){status(e.message||'Request failed.')}finally{wait(false)}
 }
 return <>
  {rows.map(r=><div key={r.key} className="ai-choice">
    <input type="checkbox" aria-label={'Select '+r.key} disabled={busy} checked={keys.includes(r.key)} onChange={e=>{
     select(e.target.checked?[...keys,r.key]:keys.filter(k=>k!==r.key));set(null);status('');
    }}/>
    <details><summary><b data-rank={r.decision}>{r.decision}</b> {r.key} · {r.summary}</summary>
    <p>{r.reasons.join(' · ')||'Completed, inactive and no visible active links.'} · {r.files??'Unknown'} files</p></details>
  </div>)}
  <div className="ai-row">
   <span>{keys.length} selected</span>
   <button disabled={busy||!keys.length} onClick={()=>run('ruleDraft')}>Draft rule</button>
   <button disabled={busy||!keys.length||keys.length>8} onClick={()=>run('evidenceDraft')}>Draft handover</button>
   <button disabled={busy||!keys.length} onClick={()=>run('files')}>Check files</button>
  </div>
  {keys.length>8&&<small>Select up to eight issues per handover.</small>}
  <p role="status">{busy?'Working…':message}</p>
  {report&&<div>
    <strong>{report.totalFiles} files · {report.hashed} hashed · {report.verifiedDuplicates.length} verified duplicate groups</strong>
    {report.verifiedDuplicates.map((group,i)=><p key={i}>Identical content · {group.map(f=>f.key+' '+f.name).join(', ')}</p>)}
    {report.repeatedNames.map((group,i)=><p key={i}>Repeated name · {group[0].name} · {group.map(f=>f.key).join(', ')}</p>)}
    <details><summary>Largest files</summary>{report.largest.map(f=><p key={f.id}>{f.key} · {f.name} · {f.bytes.toLocaleString()} bytes</p>)}</details>
    <small>Only equal-size candidates are hashed, up to 8 files and 3 MiB.</small>
  </div>}
 </>
}
