import React,{useEffect,useState} from 'react';
import {invoke} from '@forge/bridge';

/** @returns {Promise<any>} */
const artifact=payload=>invoke('vault:artifact',payload);

export function ArchiveActions({entry}){
 const [message,set]=useState('');
 const [busy,wait]=useState(false);
 const [page,edit]=useState(entry.destination?.match(/\/pages\/(\d+)/)?.[1]||'');
 const [confirmed,confirm]=useState(false);
 if(!entry.packageLocation?.startsWith('Forge ZIP'))return null;
 if(Date.now()-Date.parse(entry.endedAt)>=86400000)return <p>ZIP expired. Run the rule again.</p>;
 async function run(publish){
   const id=entry.id;
   wait(true);
   try{
     if(publish){
       set('Uploading…');
       await artifact({id,pageId:page});
       set('ZIP attached to Confluence page '+page);
       confirm(false);
     }else{
       const {hash,count}=await artifact({id});
       const chunks=[];
       for(let i=0;i<count;i++){
         set('Downloading '+(i+1)+' of '+count);
         const data=await artifact({id,index:i});
         chunks.push(Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
       }
       const blob=new Blob(chunks,{type:'application/zip'});
       const fingerprint=await crypto.subtle.digest('SHA-256',await blob.arrayBuffer());
       if(Array.from(new Uint8Array(fingerprint),v=>v.toString(16).padStart(2,'0')).join('')!==hash)throw Error('Checksum mismatch. Please retry.');
       const a=document.createElement('a');
       a.href=URL.createObjectURL(blob);
       a.download='ArchiveVault-'+id+'.zip';
       document.body.appendChild(a);a.click();a.remove();
       setTimeout(()=>URL.revokeObjectURL(a.href),60000);
       set('Verified ZIP sent to your browser. Check Downloads.');
     }
   }catch(e){set(String(e));}finally{wait(false);}
 }
 return <section style={{padding:16}}>
   <button type="button" className="button primary" disabled={busy} onClick={()=>run(false)}>Download ZIP</button>
   <p>Available for 24 hours to the person who ran the job. Scheduled ZIPs belong to the rule creator.</p>
   <details><summary>Attach ZIP to an existing Confluence page</summary>
     <p>Everyone who can view this page may gain access to Jira content, comments and files.</p>
     <label>Page ID <input value={page} inputMode="numeric" onChange={e=>{edit(e.target.value.trim());confirm(false);}}/></label>
     <p><label><input type="checkbox" checked={confirmed} onChange={e=>confirm(e.target.checked)}/> I verified the page ID and its audience.</label></p>
     <button type="button" className="button" disabled={!confirmed||busy||!/^\d+$/.test(page)} onClick={()=>run(true)}>Attach ZIP to page {page}</button>
   </details><p role="status">{message}</p>
 </section>
}

export function AutomationSettings(){
 const [url,edit]=useState(''),[secret,token]=useState(''),[status,set]=useState('Checking connection settings…'),[busy,wait]=useState(false);
 async function configure(payload){
   wait(true);
   try{
     const enabled=await invoke('vault:automation',payload);
     set(enabled?'Webhook saved. Verify email delivery in the Automation audit log.':'Webhook not configured.');
     edit('');token('');
   }catch(e){set(String(e));}finally{wait(false);}
 }
 useEffect(()=>{void configure({});},[]);
 return <fieldset className="configuration-section"><legend>Failure notifications</legend>
 <p>Connect a Jira Automation incoming webhook with a Send email action. Use {'{{webhookData.recipientsCsv}}'} for recipients and {'{{webhookData.error}}'} for the message. Save recipients with the main configuration.</p>
 <label className="configuration-row">Webhook URL <input type="password" autoComplete="off" value={url} onChange={e=>edit(e.target.value.trim())}/></label>
 <label className="configuration-row">Webhook secret <input type="password" autoComplete="new-password" value={secret} onChange={e=>token(e.target.value.trim())}/></label>
 <button type="button" className="button" disabled={!url||!secret||busy} onClick={()=>configure({url,secret})}>Save webhook separately</button>
 <button type="button" className="button" disabled={busy} onClick={()=>configure({remove:true})}>Disconnect webhook</button>
 <p role="status">{status}</p></fieldset>
}