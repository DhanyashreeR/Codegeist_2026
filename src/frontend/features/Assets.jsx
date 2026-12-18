import React,{useState,useEffect,useRef} from 'react';
import {invoke,rovo,router} from '@forge/bridge';
import {Ask} from './Assistant.jsx';
/** @returns {Promise<any>} */
const call=payload=>invoke('archiva:assets',payload);

export function AssetOptions({draft,update}){
 const [schemas,set]=useState([]),[msg,note]=useState(''),[proposal,offer]=useState('');
 const seq=useRef(0);
 useEffect(()=>{let live=true;call({op:'schemas'}).then(s=>{if(live)set(s)}).catch(()=>{if(live)note('Cannot load schemas. Check Assets access.')});return()=>{live=false;seq.current++}},[]);
 async function propose(){
  const n=++seq.current,id=crypto.randomUUID();
  note('Waiting for Rovo…');offer('');
  try{
   if(!await rovo.isEnabled())throw Error();
   await rovo.open({type:'forge',agentKey:'archiva-ai',agentName:'Archiva AI',prompt:'Suggest AQL for this filter. Use Return AQL with requestId '+id+' and valid AQL. Schema: '+JSON.stringify(schemas.find(s=>s.id===draft.assetSchema)?.name||'all')+'. Input: '+JSON.stringify(draft.assetAql)});
   for(let i=0;i<45&&seq.current===n;i++){
    await new Promise(done=>setTimeout(done,4000));
    if(seq.current!==n)return;
    const result=await call({op:'readAql',id});
    if(seq.current!==n)return;
    if(typeof result==='string'&&result){offer(result);note('');return}
   }
   if(seq.current===n)note('No suggestion received. Retry or enter AQL.');
  }catch{if(seq.current===n)note('Unable to suggest AQL. Check Rovo and Assets access.')}
 }
 function change(data){seq.current++;offer('');note('');update(data)}
 return <div className="ai-panel" style={{display:'grid',gap:10}}>
 <label>Schema <select value={draft.assetSchema||''} onChange={e=>change({assetSchema:e.target.value})}><option value="">All accessible schemas</option>{schemas.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
 <label>Asset filter <input style={{width:'70%'}} maxLength={1000} placeholder="AQL or describe the assets" value={draft.assetAql||''} onChange={e=>change({assetAql:e.target.value})}/></label>
 <div><button type="button" className="button" disabled={!draft.assetAql?.trim()} onClick={propose}>✦ Suggest AQL</button> <span role="status">{msg}</span></div>
 {proposal&&<div><code>{proposal}</code> <button type="button" className="button primary" onClick={()=>change({assetAql:proposal})}>Accept AQL</button></div>}
 </div>
}

export function Assets({catalog}){
 const [jql,filter]=useState('');
 const [project,choose]=useState(''),[draft,set]=useState({assetSchema:'',assetAql:''}),[data,show]=useState(null),[error,warn]=useState(''),[busy,wait]=useState(false);
 const seq=useRef(0);
 function clear(){seq.current++;show(null);warn('');wait(false)}
 async function scan(){
  clear();const n=seq.current;wait(true);
  try{const result=await call({project,jql,schema:draft.assetSchema,aql:draft.assetAql});if(n===seq.current)show(result)}
  catch(e){if(n===seq.current)warn(e.message)}
  finally{if(n===seq.current)wait(false)}
 }
 const rows=data?.items||[], unique=[...new Set(rows.map(a=>a.id))];
 return <main className="arch-home"><h1>Assets</h1>
 <select aria-label="Jira project" value={project} onChange={e=>{choose(e.target.value);clear()}}><option value="">Select Jira project</option>{catalog.projects.map(p=><option key={p.id} value={p.key}>{p.name}</option>)}</select>
 <input aria-label="Issue filter" value={jql} onChange={e=>{filter(e.target.value);clear()}} placeholder="Optional JQL" maxLength={1000} style={{marginLeft:10,padding:6}}/>
 <AssetOptions draft={draft} update={x=>{set({...draft,...x});clear()}}/>
 <button className="button primary" disabled={!project||busy} onClick={scan}>{busy?'Checking…':'Check linked assets'}</button>
 {project&&<Ask label="Ask about assets" prompt={'Use Inspect linked assets in '+project+' and explain risks. AQL filter: '+JSON.stringify(draft.assetAql)}/>}
 {error&&<p role="alert">{error}</p>}
 {data&&<><div className="arch-metrics">{['Retain','Review','Retired'].map(d=><div key={d} style={{background:'white',borderRadius:12,padding:16,border:'1px solid #e1ddfd'}}><span>{d}</span><strong style={{display:'block',fontSize:24}}>{new Set(rows.filter(r=>r.decision===d).map(r=>r.id)).size}</strong></div>)}</div><p>{unique.length} assets · {data.checked} issues checked {data.more?'· Partial results, narrow the search with JQL':''}</p>
 {unique.map(id=>{
 const linked=rows.filter(a=>a.id===id).sort((a,b)=>a.opened.localeCompare(b.opened)),a=linked[0];
 return <section className="ai-panel" key={id} style={{display:'block',marginBlock:12}}>
 <button className="link-button" onClick={()=>router.open('/jira/assets/object/'+id)}>{a.key}</button> <strong>{a.name}</strong> · {a.type} · <b style={{color:a.decision==='Retain'?'#b42318':a.decision==='Review'?'#905100':'#11654a'}}>{a.decision}</b>
 <p>{Object.entries(a.fields).map(([k,v])=>k+' — '+v).join(' · ')||'No lifecycle status available'}</p>
 <details><summary>Issue timeline ({linked.length})</summary>
 {a.created&&<p>{a.created.slice(0,10)} · Asset created</p>}{linked.map(i=><p key={i.issue}>{i.opened.slice(0,10)} · <button className="link-button" onClick={()=>router.open('/browse/'+i.issue)}>{i.issue}</button> {i.summary} · {i.status}</p>)}{a.updated&&<p>{a.updated.slice(0,10)} · Asset last updated</p>}</details>
 <Ask label="Draft decommissioning report" prompt={'Use Inspect linked assets for project '+project+' and object '+a.key+'. Check linked issues and incidents with Knowledge Rescue. Prepare a private decommissioning report using Prepare knowledge for review. Include status, timeline, resolutions, dependencies and gaps. Do not publish.'}/>
 </section>})}</>}
 </main>
}
