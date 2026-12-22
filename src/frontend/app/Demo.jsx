import React, {useState} from 'react';
import './demo.css';

// Self-contained public examples. No Jira client, bridge, storage or external URLs.
const issues = [
  {id:'KAN-6', title:'Payment gateway timeout', state:'Review', reason:'Keep the incident resolution available to the checkout team.', file:'postmortem.txt', note:'A burst of retries exhausted the connection pool. Cap retries at three and use exponential backoff.'},
  {id:'KAN-1', title:'Checkout gateway maintenance', state:'Retain', reason:'The linked production gateway is still in use.', file:'gateway.txt', note:'Checkout Gateway · Production · Active'},
  {id:'KAN-4', title:'Legacy checkout server retirement', state:'Ready', reason:'The server is retired and the migration is complete.', file:'handover.txt', note:'Traffic migrated to the replacement gateway. Legacy server retired.'}
];
const tabs=['Overview','Attachments','Rule preview','Ask Archiva'];
export function Demo(){
  const [tab,go]=useState(0);
  const [scope,select]=useState('Ready');
  const [files,include]=useState(true);
  const [destination,choose]=useState('Download ZIP');
  const [preview,show]=useState(false);
  const [query,search]=useState('');
  const selected=issues.filter(i=>i.state===scope);
  const visible=issues.filter(i=>Object.values(i).join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="publicDemo"><main>
    <header><strong>◈ Archiva</strong><span>Public demo · Sample data</span></header>
    <nav>{tabs.map((t,i)=><button key={t} aria-pressed={tab===i} onClick={()=>go(i)}>{t}</button>)}</nav>
    {tab===0 && <>
      <h1>Archive readiness</h1>
      <p>My Software Team · {issues.length} issues · {issues.filter(i=>i.file).length} files</p>
      <input type="search" aria-label="Search sample issues" placeholder="Search issues or resolutions" value={query} onChange={e=>search(e.target.value)}/>
      {!visible.length && <p>No matching issues.</p>}
      {visible.map(i=><details key={i.id}><summary><em className={i.state}>{i.state}</em><b>{i.id}</b> {i.title}</summary><p>{i.reason}</p>{i.note}</details>)}
      <button className="start" onClick={()=>go(2)}>Preview a rule →</button>
    </>}
    {tab===1 && <><h1>Attachments</h1>{issues.map(i=><details key={i.id}><summary><b>{i.id}</b> {i.file}</summary><p>{i.note}</p></details>)}</>}
    {tab===2 && <><h1>Preview an archive rule</h1><section onChange={()=>show(false)}>
      <label>Readiness <select value={scope} onChange={e=>select(e.target.value)}>{issues.map(i=><option key={i.state}>{i.state}</option>)}</select></label>
      <label><input type="checkbox" checked={files} onChange={e=>include(e.target.checked)}/> Include attachments</label>
      <label>Destination <select value={destination} onChange={e=>choose(e.target.value)}><option>Download ZIP</option><option>Confluence</option><option>Local folder</option></select></label>
      <button className="start" onClick={()=>show(true)}>Simulate dry run</button>
      {preview && <div role="status"><h3>{destination} · {selected.length} issue · {files?selected.length:0} files</h3>
      {selected.map(i=><p key={i.id}>{i.id} · {i.title} {files && ' · '+i.file}<br/>{i.state!=='Ready' && 'Needs review before archiving. '}{i.reason}</p>)}
      Nothing was saved or exported.</div>}
    </section></>}
    {tab===3 && <><h1>Ask Archiva</h1><p>Example answers from the demo records. Live Rovo requires sign-in.</p>
      {issues.map(i=><details key={i.id}><summary>What happened in {i.id}?</summary><p>{i.note}</p><b>{i.id} · {i.file}</b></details>)}</>}
  </main></div>
}
