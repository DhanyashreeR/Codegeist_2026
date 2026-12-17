import { zipSync, strToU8 } from 'fflate';

export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_ITEMS = 50;
export function scopedQuery(rule) {
  const ids = rule.projectIds;
  if (!Array.isArray(ids) || !ids.length || ids.some(id => !/^\d+$/.test(id))) throw Error('Select valid Jira projects.');
  let raw = rule.jql.trim();
  if (rule.selection === 'filter') {
    if (!/^\d+$/.test(rule.filterId)) throw Error('Invalid filter ID.');
    raw = 'filter = ' + rule.filterId;
  }
  const sort = raw.match(/\border\s+by\s+[\w.\[\] ,"_-]+$/i);
  const clause = sort ? raw.slice(0,sort.index).trim() : raw;
  return 'project in (' + ids.join(',') + ')' + (clause ? ' AND (' + clause + ')' : '') + (sort ? ' '+sort[0] : '');
}

export function scheduleSlot(rule, now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: rule.timezone, year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'
  }).formatToParts(now).map(p=>[p.type,p.value]));
  const day = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday);
  if (rule.frequency === 'weekly' && !rule.weekdays.includes(day)) return null;
  if (rule.frequency === 'monthly' && +parts.day !== rule.monthDay) return null;
  const [h,m] = rule.time.split(':').map(Number);
  const late = (+parts.hour-h)*60 + (+parts.minute-m);
  return late>=0 && late<15 ? parts.year+parts.month+parts.day : null;
}

export async function buildSnapshot(rule, issues, dry, download, enrich) {
  const files = Object.create(null);
  const issueDetails = [];
  let bytes = 0, attachmentsDownloaded = 0;
  function check(size) {
    if (!Number.isSafeInteger(size) || size<0 || bytes+size>MAX_BYTES) throw Error('Archive exceeds 10 MiB. Narrow the query or skip attachments.');
  }
  function add(name,data) {
    check(data.length);
    if(files[name]) throw Error('Duplicate archive entry.');
    files[name]=data;
    bytes+=data.length;
  }
  if(issues.length > MAX_ITEMS) throw Error('Select at most 50 issues per run.');
  for(const issue of issues) {
    const {fields,key} = issue;
    if(!/^[A-Z][A-Z0-9_]*-\d+$/.test(key) || !rule.projectIds.map(String).includes(String(fields.project?.id))) throw Error('Jira returned an issue outside the allowed projects.');
    issueDetails.push({issueKey:key,updatedAt:fields.updated,specialId:String(fields[rule.metadataField] ?? key).slice(0,1000),directory:dry?'':key+'/',status:dry?'Would archive':'Archived'});
    if(!dry) {
      await enrich(issue);
      add(key+'/issue.json', strToU8(JSON.stringify(issue,null,2)));
    }
    if(rule.attachmentHandling==='export') for(const a of fields.attachment??[]) {
      check(a.size);
      if(!/^\d+$/.test(a.id)) throw Error('Invalid attachment ID.');
      if(dry){bytes+=a.size;continue;}
      const data=await download(a.id);
      if(data.length!==a.size) throw Error('Attachment size mismatch for '+key);
      add(key+'/attachments/'+a.id+'-'+a.filename.replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,130),data);
      attachmentsDownloaded++;
    }
  }
  if(!dry) add('manifest.json',strToU8(JSON.stringify({rule:rule.name,issues:issueDetails,attachmentsDownloaded},null,2)));
  return {issueDetails,attachmentsDownloaded,zip:dry?null:zipSync(files,{level:1})};
}