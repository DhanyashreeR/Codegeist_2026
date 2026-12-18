import {Intelligence} from '../features/Assistant.jsx';
import React from 'react';

const paths={
 assets:'M12 2 22 7v10l-10 5-10-5V7z M2 7l10 5 10-5 M12 12v10',
 overview:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 rules:'M4 6h4m4 0h8M4 12h10m4 0h2M4 18h2m4 0h10 M8 4h4v4H8z M14 10h4v4h-4z M6 16h4v4H6z',
 explorer:'M3 4h18v5H3z M5 9v11h14V9 M10 13h4',
 attachments:'M20 11 11 20a6 6 0 0 1-8-8L13 2a4 4 0 0 1 6 6L9 18a2 2 0 0 1-3-3l9-9',
 favorites:'M12 2 15 8.6 22 9.6 17 14.6 18.2 22 12 18.4 5.8 22 7 14.6 2 9.6 9 8.6Z',
 process:'M2 12h5L10 4l4 16 3-8h5',
 configuration:'M10 2h4l1 3 3 1 3 4-2 2 2 3-3 4-3-1-1 4h-4l-1-4-3 1-3-4 2-3-2-2 3-4 3-1Z M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0'
};
export function SymbolIcon({name}){
 return <svg aria-hidden="true" width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]}/></svg>
}
const links=[['overview','Overview'],['rules','My Rules'],['explorer','Archives'],['attachments','Attachments'],['assets','Assets'],['favorites','Favorites'],['process','Activity'],['configuration','Settings']];
export function Navigation({page,go,editing,admin}){
 return <nav className="arch-nav" aria-label="Archiva">
  <div className="arch-brand"><svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="#6044de"/><path d="M6 23l12 6 12-6" stroke="#8ffff3" strokeWidth="3" fill="none"/><path d="M6 17l12 6 12-6" stroke="#c7bbff" strokeWidth="3" fill="none"/><path d="M6 12l12-6 12 6-12 6z" fill="white"/></svg>Archiva</div>
  {links.filter(([id])=>admin||id!=='configuration').map(([id,label])=><button key={id} disabled={editing} aria-current={(page==='audit'?'process':page)===id?'page':undefined} onClick={()=>go(id)}><SymbolIcon name={id}/>{label}</button>)}
 </nav>
}
export function Overview({catalog,rules,processes,go}){
 const archives=processes.filter(r=>!r.dryRun&&r.status==='Succeeded'&&r.packageLocation?.startsWith('Forge ZIP')&&Date.parse(r.endedAt)+86400000>Date.now());
 const metrics=[['rules','Active rules',rules.filter(r=>r.enabled).length],['explorer','Unexpired archives',archives.length],['attachments','Files in archives',archives.reduce((n,r)=>n+(r.exported||0),0)]];
 return <main className="arch-home"><h1>Overview</h1>
  <div className="arch-metrics">{metrics.map(([id,label,value])=><button key={id} onClick={()=>go(id)}><i><SymbolIcon name={id}/></i><span>{label}</span><strong>{value}</strong></button>)}</div>
  <Intelligence catalog={catalog}/>
  <section><header><h2>Recent activity</h2><button onClick={()=>go('process')}>View all →</button></header>
  {!processes.length&&<p>No runs yet</p>}
  {processes.slice(0,7).map(row=><div className="arch-run" key={row.id}>
    <SymbolIcon name={row.dryRun?'rules':'explorer'}/><strong>{row.ruleName}</strong>
    <span>{row.dryRun?'Dry run':'Export'}</span>
    <time>{new Date(row.startedAt).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</time>
    <b data-status={row.delivery&&!row.delivery.delivered?'Failed':row.status}>{row.delivery?(row.delivery.delivered?'Saved locally':'Delivery failed'):row.status}</b>
  </div>)}</section>
 </main>
}
