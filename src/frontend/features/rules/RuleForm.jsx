import React,{useState,useRef} from 'react';
import {newRule,supportedTimezones,validateRule,weekdayNames,describeSchedule,describeIssueSelection} from '../../../shared/domain/rules.js';
import {choices,Field,SelectField} from '../../components/FormField.jsx';
import {ProjectPicker} from '../../components/ProjectPicker.jsx';
import {stepErrors,previewWarning,destinationKind} from '../../domain/wizard.js';
import '../../styles/wizard.css';

const zones=supportedTimezones.map(value=>({label:value,value}));
const steps=['Select','Content','Destination','Review'];

function Options({label,items,value,change}){
  return <div role="group" aria-label={label} className="aw-options">
    {items.map(([id,text])=><button type="button" key={id} aria-pressed={value===id} onClick={()=>change(id)}>{text}</button>)}
  </div>
}

export function RuleForm({rule,defaultPath='',catalog,onSave,onCancel,onCheckIssues,allowDryRun}){
 const [draft,setDraft]=useState(()=>({...newRule(),exportPath:defaultPath||'zip',...rule}));
 const [kind,setKind]=useState(()=>destinationKind(draft.exportPath));
 const paths=useRef({[destinationKind(draft.exportPath)]:draft.exportPath});
 const [step,go]=useState(0),[saving,saveBusy]=useState(false);
 const [errors,mark]=useState(/** @type {Record<string,string>} */({}));
 const [error,alert]=useState(''),[checking,checkBusy]=useState(false);
 const [result,preview]=useState(null),[failure,fail]=useState('');
 const version=useRef(0);
 const projects=catalog.projects.filter(p=>draft.projectIds.includes(p.id));
 const selected=draft.selection==='filter'&&catalog.filters.find(f=>f.id===draft.filterId);
 const name=draft.name.trim()||selected?.name||projects.map(p=>p.key).join(', ')+' archival rule';
 const next={...draft,name,scope:draft.projectIds.length>1?'global':'project',exportPath:draft.exportPath.trim(),description:draft.description.trim()};
 const files=draft.attachmentHandling==='export';
 const warning=previewWarning(result,files);
 const validation=validateRule(next);
 if(kind!==destinationKind(next.exportPath))validation.exportPath=kind==='page'?'Enter a Confluence page URL with a numeric page ID.':'Enter a matching destination.';
 if(kind==='page'&&!/^https:\/\/[^/]+\/wiki\/(?:[^?#]*\/)?pages\/\d+(?:[/?#]|$)/i.test(next.exportPath))validation.exportPath='Use the full Confluence URL containing /pages/<page ID>.';

 function update(change){
   if(['projectIds','filterId','selection','jql'].some(k=>k in change)){
     version.current++;preview(null);fail('');checkBusy(false);
   }
   setDraft(current=>({...current,...change}));mark({});alert('');
 }
 function changeKind(value){
   paths.current[kind]=draft.exportPath;
   setKind(value);
   update({exportPath:value==='zip'?'zip':paths.current[value]||''});
 }
 function valid(index){
   const found=stepErrors(validation,index);
   mark(found);
   if(Object.keys(found).length){alert(Object.values(found)[0]);return false}
   alert('');return true;
 }
 async function check(){
   if(!valid(0))return;
   const request=++version.current;
   preview(null);fail('');checkBusy(true);
   try{
     const data=await onCheckIssues(next);
     if(version.current===request)preview(data);
   }catch(e){if(version.current===request)fail(e.message||'Preview failed.')}
   finally{if(version.current===request)checkBusy(false)}
 }
 function move(target){
   if(target>step&&!valid(step))return;
   if(target>step&&!result&&!checking)void check();
   mark({});alert('');go(target);
 }
 async function save(dry){
   for(let i=0;i<steps.length;i++)if(!valid(i)){go(i);return}
   if(Object.keys(validation).length){alert(Object.values(validation)[0]);return}
   saveBusy(true);
   try{await onSave(next,rule?.id,dry)}
   catch(e){alert(e.message||'Unable to save.')}
   finally{saveBusy(false)}
 }
 const summary=<div className="aw-preview" role="status">
   {checking?'Checking Jira…':failure||(!result?'Matching issues':result.overLimit?warning:
     <span><strong>{result.issues}</strong> issues · <strong>{result.attachments}</strong> attachments · {result.bytes<1024?result.bytes+' B':(result.bytes/1048576).toLocaleString(undefined,{maximumFractionDigits:3})+' MiB'} in files</span>)}
   <button className="button" disabled={checking||saving} onClick={check}>{result?'Refresh':'Preview'}</button>
 </div>;
 return <div className="rule-form aw">
  <header><h2>{rule?'Edit archive rule':'Create archive rule'}</h2><button className="aw-close" aria-label="Close" disabled={saving} onClick={onCancel}>×</button></header>
  <nav aria-label="Rule steps">{steps.map((title,i)=><button key={title} disabled={saving||i>=step} aria-current={i===step?'step':undefined} onClick={()=>move(i)}><b>{i<step?'✓':i+1}</b>{title}</button>)}</nav>
  {error&&<p role="alert" className="field-error">{error}</p>}
  {step===0&&<>
   <Field id="projects" label="Projects" error={errors.projects}>
    <ProjectPicker id="projects" projects={catalog.projects} selectedIds={draft.projectIds} onChange={projectIds=>update({projectIds})} className="form-project-picker" invalid={!!errors.projects}/>
   </Field>
   <Options label="Select issues using" items={[[ 'filter','Saved Jira filter'],['jql','Custom JQL']]} value={draft.selection} change={selection=>{if(selection!==draft.selection)update({selection,filterId:'',jql:''})}}/>
   {draft.selection==='filter'?<Field id="filter" label="Saved filter" error={errors.filterId||errors.jql}><SelectField id="filter" value={draft.filterId} placeholder="Choose a filter" options={catalog.filters.map(f=>({label:f.name,value:f.id}))} onChange={filterId=>update({filterId,jql:catalog.filters.find(f=>f.id===filterId)?.jql||''})}/></Field>:
   <Field id="jql" label="JQL" error={errors.jql}><textarea id="jql" rows={3} value={draft.jql} onChange={e=>update({jql:e.target.value})}/></Field>}
   {summary}
  </>}
  {step===1&&<>
   <h3>Include in ZIP</h3>
   <div className="aw-content">
    <label><input type="checkbox" checked disabled/> Issue details, comments and links</label>
    <label><input type="checkbox" checked={files} onChange={e=>update({attachmentHandling:e.target.checked?'export':'skip'})}/> Attachment files</label>
    <label><input type="checkbox" checked={draft.exportIssueHistory} onChange={e=>update({exportIssueHistory:e.target.checked})}/> Change history</label>
   </div>
   <Field id="metadataField" label="Metadata field (optional)" error={errors.metadataField}><SelectField id="metadataField" value={draft.metadataField} placeholder="None" options={catalog.metadataFields.map(f=>({label:f.name,value:f.id}))} onChange={metadataField=>update({metadataField})}/></Field>
   {summary}
  </>}
  {step===2&&<>
   <Options label="Destination" items={[['zip','Download ZIP'],['folder','Folder'],['page','Confluence'],['link','Other URL']]} value={kind} change={changeKind}/>
   {kind!=='zip'&&<Field id="exportPath" label={kind==='folder'?'Folder path':kind==='page'?'Page URL':'HTTPS URL'} error={errors.exportPath}><input id="exportPath" value={draft.exportPath} onChange={e=>update({exportPath:e.target.value})}/></Field>}
   <p className="aw-note">{{zip:'Download from Activity within 24 hours.',folder:'Only the paired Windows folder receives files automatically. Synced OneDrive folders work through the helper.',page:'Publish manually from Activity to a page on this site.',link:'Reference only. Download the ZIP and upload it yourself.'}[kind]}</p>
   <section className="form-row form-group" aria-labelledby="schedule-heading"><h3 id="schedule-heading" className="field-label">When *</h3><div className="field-content"><div className="form-grid three">
      <Field id="frequency" label="Frequency" error={errors.frequency}><SelectField id="frequency" value={draft.frequency} options={choices('daily', 'weekly', 'monthly')} onChange={frequency => update({ frequency })}/></Field>
      <Field id="time" label="Run at" error={errors.time}><input id="time" type="time" value={draft.time} onChange={event => update({ time: event.target.value })}/></Field>
      <Field id="timezone" label="Timezone" error={errors.timezone}><SelectField id="timezone" value={draft.timezone} options={zones} onChange={timezone => update({ timezone })}/></Field>
    </div>
    {draft.frequency === 'weekly' && <Field id="weekdays" label="Days of the week *" error={errors.weekdays}><select id="weekdays" multiple value={draft.weekdays.map(String)} onChange={event => update({ weekdays: Array.from(event.target.selectedOptions, option => Number(option.value)) })}>{weekdayNames.map((label, index) => <option key={label} value={index}>{label}</option>)}</select></Field>}
    {draft.frequency === 'monthly' && <Field id="monthDay" label="Day of month *" error={errors.monthDay}><input id="monthDay" type="number" min="1" max="31" value={draft.monthDay} onChange={event => update({ monthDay: Number(event.target.value) })}/></Field>}</div></section>
   <label className="aw-enabled"><input type="checkbox" checked={draft.enabled} onChange={e=>update({enabled:e.target.checked})}/> Enable rule and schedule</label>
  </>}
  {step===3&&<>
    <Field id="ruleName" label="Rule name" error={errors.name}><input id="ruleName" placeholder={name} value={draft.name} maxLength={120} onChange={e=>update({name:e.target.value})}/></Field>
    <Field id="description" label="Description" error={errors.description}><textarea id="description" rows={2} maxLength={2000} value={draft.description} onChange={e=>update({description:e.target.value})}/></Field>
    <dl>
     <dt>Projects</dt><dd>{projects.map(p=>p.name).join(', ')}</dd>
     <dt>Selection</dt><dd>{describeIssueSelection(next,catalog.filters)}</dd>
     <dt>Content</dt><dd>Issues, comments, links{files?', attachment files':''}{draft.exportIssueHistory?', history':''}</dd>
     {draft.metadataField&&<><dt>Metadata</dt><dd>{catalog.metadataFields.find(f=>f.id===draft.metadataField)?.name||draft.metadataField}</dd></>}
     <dt>Destination</dt><dd>{kind==='zip'?'ZIP · 24 hours':next.exportPath}</dd>
     <dt>Schedule</dt><dd>{draft.enabled?describeSchedule(next):'Disabled'}</dd>
    </dl>
    {summary}
    <p className="aw-note">50 issues · 10 MiB including issue data. Preview counts matching files before exclusions.</p>
  </>}
  {warning&&!result?.overLimit&&step!==0&&<p role="alert">{warning}</p>}
  <footer className="form-actions">
   <button className="button" disabled={saving} onClick={onCancel}>Cancel</button>
   {step>0&&<button className="button" disabled={saving} onClick={()=>move(step-1)}>Back</button>}
   {step<3?<button className="button primary" onClick={()=>move(step+1)}>Next →</button>:<>
    {allowDryRun&&draft.enabled&&!draft.manualRunRequest&&<button className="button" disabled={saving||checking} onClick={()=>save(true)}>Save &amp; dry run</button>}
    <button className="button primary" disabled={saving||checking} onClick={()=>save(false)}>{saving?'Saving…':rule?'Save changes':'Save rule'}</button>
   </>}
  </footer>
 </div>
}
