import {unzipSync, strFromU8} from 'fflate';

export function openPackage(bytes) {
  const files=unzipSync(bytes);
  const manifest=JSON.parse(strFromU8(files['manifest.json']));
  const issues=manifest.issues.map(({issueKey:key})=>{
    const issue=JSON.parse(strFromU8(files[key+'/issue.json']));
    const prefix=key+'/attachments/';
    const attachments=Object.keys(files).filter(path=>path.startsWith(prefix)).map(path=>{
      const stored=path.slice(prefix.length);
      const meta=issue.fields.attachment?.find(a=>String(a.id)===stored.split('-')[0]);
      return {key,path,name:meta?.filename||stored,data:files[path],type:meta?.mimeType||''};
    });
    return {key,issue,attachments,name:issue.fields.summary||key};
  });
  return {issues,files};
}

export function match(item, query) {
  return [item.key,item.name,item.issue?.fields.status?.name,...(item.attachments||[]).map(a=>a.name)]
    .some(value=>value?.toLowerCase().includes(query.trim().toLowerCase()));
}

export function saveFile(data,name) {
  const a=document.createElement('a');
  a.download=name.replace(/[\\/]/g,'_');
  a.href=URL.createObjectURL(new Blob([data],{type:'application/octet-stream'}));
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),60000);
}

export async function verifiedZip(id,artifact,progress) {
  const {hash,count}=await artifact({id});
  const chunks=[];
  for(let index=0;index<count;index++){
    progress('Downloading '+(index+1)+' of '+count);
    const data=await artifact({id,index});
    chunks.push(Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
  }
  const buffer=await new Blob(chunks).arrayBuffer();
  const fingerprint=await crypto.subtle.digest('SHA-256',buffer);
  if(Array.from(new Uint8Array(fingerprint),v=>v.toString(16).padStart(2,'0')).join('')!==hash)
    throw Error('Checksum mismatch. Please retry.');
  return new Uint8Array(buffer);
}

