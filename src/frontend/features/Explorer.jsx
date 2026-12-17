import React,{useState,useEffect} from 'react';
import {openPackage,match,saveFile,verifiedZip} from '../domain/explorer.js';
import '../styles/explorer.css';

const date=t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
const size=n=>n<1024?n+' B':n<1048576?Math.ceil(n/1024)+' KB':(n/1048576).toFixed(1)+' MB';
const count=(n,s)=>n+' '+s+(n===1?'':'s');
function Icon({name}) {
 const paths={grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',list:'M4 5h16M4 12h16M4 19h16',search:'M16 16l5 5 M18 10a8 8 0 1 1-16 0 8 8 0 1 1 16 0',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5',close:'M5 5l14 14M19 5 5 19'};
 return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d={paths[name]}/></svg>
}
function Folder(){
 return <svg width="43" height="36" viewBox="0 0 48 40" aria-hidden="true"><path fill="#5740c9" d="M2 8Q2 4 6 4h12l5 5h19q4 0 4 4v20q0 4-4 4H6q-4 0-4-4Z"/><rect x="6" y="12" width="36" height="16" rx="2" fill="#deebff"/><rect x="2" y="15" width="44" height="22" rx="4" fill="#8b79eb"/></svg>
}
function Preview({file}){
 const [url,set]=useState('');
 useEffect(()=>{
   if(!/^image\/(png|jpeg|gif|webp)$/.test(file.type))return;
   const src=URL.createObjectURL(new Blob([file.data],{type:file.type}));
   set(src);return ()=>URL.revokeObjectURL(src);
 },[file]);
 if(url)return <img src={url} alt={file.name}/>;
 if(file.type.startsWith('text/')||/\.(txt|csv|json|md|log)$/i.test(file.name))
   return <pre>{new TextDecoder().decode(file.data.slice(0,32768))}{file.data.length>32768?'…':''}</pre>;
 return <p>Download to view this file.</p>
}

export function Explorer({processes,artifact,initial=null,mode='explorer',favorites}){
 const filesOnly=mode==='attachments';
 const [stars,setStars]=useState(/** @type {string[]} */([]));
 const [saving,save]=useState(true);
 useEffect(()=>{let live=true;favorites({}).then(ids=>{if(live)setStars(ids)}).catch(e=>{if(live)status(String(e))}).finally(()=>{if(live)save(false)});return ()=>{live=false}},[favorites]);
 async function toggle(id){
   save(true);
   try{setStars(await favorites({id,star:!stars.includes(id)}))}
   catch(e){status(String(e))}finally{save(false)}
 }
 const [run,setRun]=useState(/** @type {any} */(initial));
 const [issue,pick]=useState(/** @type {any} */(null));
 const [file,preview]=useState(/** @type {any} */(null));
 const [query,search]=useState(''),[grid,layout]=useState(true),[tab,show]=useState(filesOnly?'Attachments':'Issues');
 const [message,status]=useState(''),[busy,wait]=useState(false),[now,tick]=useState(Date.now());
 const [filter,select]=useState('All');
 useEffect(()=>{const timer=setInterval(()=>tick(Date.now()),15000);return ()=>clearInterval(timer)},[]);
 function reset(){search('');preview(null);pick(null);show(filesOnly?'Attachments':'Issues');status('');select('All')}
 async function enter(row){
   wait(true);
   try{
     const bytes=await verifiedZip(row.id,artifact,status);
     setRun({...row,bytes,...openPackage(bytes)});reset();
   }catch(e){status(e.message||String(e))}finally{wait(false)}
 }
 const rows=processes.filter(r=>(mode!=='favorites'||stars.includes(r.id))&&(!filesOnly||r.exported>0)&&r.status==='Succeeded'&&!r.dryRun&&r.packageLocation?.startsWith('Forge ZIP'));
 const issues=run?.issues||[],files=issues.flatMap(i=>i.attachments);
 const projects=[...new Set(issues.map(i=>i.issue.fields.project?.key).filter(Boolean))];
 const byProject=i=>filter==='All'||i.issue.fields.project?.key===filter;
 const visible=issues.filter(i=>byProject(i)&&match(i,query));
 const attachments=(issue?issue.attachments:issues.filter(byProject).flatMap(i=>i.attachments)).filter(a=>match(a,query));
 const available=rows.filter(r=>r.ruleName.toLowerCase().includes(query.trim().toLowerCase())&&(filter==='All'||(Date.parse(r.endedAt)+86400000>now?'Active':'Expired')===filter));
 const list=!run?available:issue||tab==='Attachments'?attachments:visible;
 const focused=issue||issues.find(i=>i.key===file?.key);
 return <main className="vault">
   <div className="vhead"><h1>{filesOnly?'Attachments':mode==='favorites'?'Favorites':'Archives'}</h1>
    {run&&<button className="vprimary" onClick={()=>saveFile(run.bytes,'Archiva-'+run.id+'.zip')}><Icon name="download"/> Download ZIP</button>}
   </div>
   <div className="vpath"><button disabled={!run||!!initial&&!issue} onClick={()=>{reset();if(!initial)setRun(null)}}>{mode==='favorites'?'Favorites':filesOnly?'Choose archive':'All archives'}</button>
   {run&&<><span>/</span><button disabled={!issue} onClick={reset}>{run.ruleName}</button></>}
   {issue&&<><span>/</span>{issue.key}</>}
   {run&&<time>{date(run.endedAt)}</time>}</div>
   <div className="vtools">
    <label><Icon name="search"/><input type="search" aria-label="Search" placeholder={run?'Search this archive':'Search archives'} value={query} onChange={e=>search(e.target.value)}/></label>
    {!issue&&(!run||projects.length>1)&&<select aria-label={run?'Project':'Availability'} value={filter} onChange={e=>select(e.target.value)}><option value="All">{run?'All projects':'All statuses'}</option>{(run?projects:['Active','Expired']).map(p=><option key={String(p)}>{String(p)}</option>)}</select>}
    <div className="vmodes">{['grid','list'].map(mode=><button key={mode} aria-label={mode+' view'} aria-pressed={grid===(mode==='grid')} onClick={()=>layout(mode==='grid')}><Icon name={mode}/></button>)}</div>
   </div>
   {run&&!issue&&!filesOnly&&<div className="vtypes">{['Issues','Attachments'].map((t,i)=><button key={t} aria-pressed={tab===t} onClick={()=>{show(t);preview(null)}}>{t} <small>{i?files.length:issues.length}</small></button>)}</div>}
   {message&&<p role="status">{message}</p>}
   <div className={'vbody'+(focused?' split':'')}>
    <div>
    <div className={grid?'vgrid':'vlist'}>
    {list.map(item=>{
      const expires=Date.parse(item.endedAt)+86400000;
      const expired=!run&&expires<=now;
      const isFile=!!item.path;
      const ext=isFile?item.name.split('.').pop().slice(0,4).toUpperCase():'';
      return <div className="vwrap" key={item.id||item.path||item.key}><button className="vitem" disabled={busy||expired} aria-pressed={file===item} onClick={()=>{
        if(!run)void enter(item);else if(isFile)preview(item);else{pick(item);search('');preview(null)}
      }}>
       {isFile?<b className="vfile" data-type={ext}>{ext}</b>:<Folder/>}
       <strong>{item.ruleName||item.name}</strong>
       <span>{!run?date(item.endedAt):item.key}</span>
       <small>{!run?count(item.archived,'issue')+' · '+count(item.exported,'file'):isFile?size(item.data.length):count(item.attachments.length,'file')}</small>
       {!run&&<em>{expired?'Expired':'Expires '+date(expires)}</em>}
      </button>
      {!run&&<button className="vstar" disabled={saving} aria-label={'Favorite '+item.ruleName} aria-pressed={stars.includes(item.id)} onClick={()=>toggle(item.id)}>{stars.includes(item.id)?'★':'☆'}</button>}
      </div>
    })}
    </div>
    {!list.length&&<p className="vempty">{query||filter!=='All'?'No matches':issue||run?'No files here':mode==='favorites'?'No favorites yet':filesOnly?'No attachments':'No archives yet'}</p>}
    </div>
    {focused&&<aside>
     <button className="vclose" aria-label="Close panel" onClick={()=>file?preview(null):reset()}><Icon name="close"/></button>
     <small>{focused.key}</small><h2>{file?.name||focused.name}</h2>
     {file?<><p>{size(file.data.length)}</p><Preview key={file.path} file={file}/><button className="vprimary" onClick={()=>saveFile(file.data,file.name)}><Icon name="download"/> Download file</button></>:
     <><p>{focused.issue.fields.status?.name} · {focused.issue.fields.priority?.name}</p><p>{focused.issue.fields.assignee?.displayName||'Unassigned'}</p><p>{count(focused.issue.comments?.length||0,'comment')}</p><button className="vprimary" onClick={()=>saveFile(run.files[focused.key+'/issue.json'],focused.key+'.json')}><Icon name="download"/> Issue JSON</button></>}
    </aside>}
   </div>
 </main>
}
