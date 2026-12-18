import {MAX_BYTES,MAX_ITEMS,scopedQuery} from '../../shared/domain/selection.js';

export async function previewRule(request,rule) {
  const jql=scopedQuery(rule);
  const seen=new Set();
  let token,issues=0,attachments=0,bytes=0;
  do {
    const response=await request('/rest/api/3/search/jql',{
      method:'POST',headers:{Accept:'application/json','Content-Type':'application/json'},
      body:JSON.stringify({jql,fields:['project','attachment'],maxResults:MAX_ITEMS+1,nextPageToken:token})
    });
    if(!response.ok)throw Error(response.status===400?'Check the JQL or saved filter.':'Jira preview failed (HTTP '+response.status+').');
    const page=await response.json();
    if(!Array.isArray(page.issues))throw Error('Jira returned an incomplete preview.');
    for(const {fields} of page.issues){
      if(!rule.projectIds.map(String).includes(String(fields.project?.id)))throw Error('Unexpected project in preview.');
      if(++issues>MAX_ITEMS)return {issues,overLimit:true,attachments:null,bytes:null};
      for(const file of fields.attachment||[]){
        if(!Number.isSafeInteger(file.size)||file.size<0)throw Error('Attachment size unavailable.');
        attachments++;
        bytes+=file.size;
      }
    }
    token=page.nextPageToken;
    if(token&&seen.has(token))throw Error('Incomplete Jira preview. Retry.');
    seen.add(token);
  }while(token);
  return {issues,attachments,bytes,overLimit:false};
}

export function previewWarning(result,includeFiles){
  if(!result)return '';
  if(result.overLimit)return 'More than '+MAX_ITEMS+' issues. Narrow the selection.';
  if(includeFiles&&result.bytes>=MAX_BYTES)return 'Files alone reach the 10 MiB limit. Narrow the selection or skip attachments.';
  return '';
}

export function destinationKind(path){
  if(path==='zip')return 'zip';
  if(/^https:\/\//i.test(path))return /\/wiki\/.*pages\/\d+/.test(path)?'page':'link';
  return 'folder';
}

const groups=[['projects','selection','filterId','jql'],['attachmentHandling','metadataField','assetMode'],['destinationId','exportPath','frequency','weekdays','monthDay','time','timezone'],['name','description']];
export function stepErrors(errors,step){
  return Object.fromEntries(Object.entries(errors).filter(([key])=>groups[step].includes(key)));
}
