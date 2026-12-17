import React, { useState } from 'react';
import { newRule, supportedTimezones, validateRule, weekdayNames } from '../../../shared/domain/rules.js';
import { choices, Field, SelectField } from '../../components/FormField.jsx';
import { ProjectPicker } from '../../components/ProjectPicker.jsx';

const timezoneLabels = {
  'Europe/Berlin': 'Germany — Europe/Berlin',
  'Asia/Kolkata': 'India — Asia/Kolkata',
};
const zones = supportedTimezones.map(value => ({ label: timezoneLabels[value], value }));

export function RuleForm({ rule, defaultPath = "", catalog, onSave, onCancel, onCheckIssues }) {
  const [draft, setDraft] = useState(() => rule ? {
    ...newRule(), ...rule, projectIds: [...rule.projectIds],
  } : { ...newRule(), exportPath: defaultPath || "zip" });
  const [errors, setErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [error, setError] = useState('');
  const [matchMessage, setMatchMessage] = useState('');
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const update = change => setDraft(current => ({ ...current, ...change }));

  function submission() {
    const selectedFilter = catalog.filters.find(filter => filter.id === draft.filterId);
    const projectNames = catalog.projects.filter(project => draft.projectIds.includes(project.id)).map(project => project.key).join(', ');
    return {
      ...draft,
      name: rule?.name || selectedFilter?.name || `${projectNames || 'Jira'} archival rule`,
      scope: draft.projectIds.length > 1 ? 'global' : 'project',
      exportPath: draft.exportPath.trim(),
      description: draft.description.trim(),
    };
  }

  async function save() {
    const next = submission();
    const nextErrors = validateRule(next);
    setErrors(nextErrors);
    setError('');
    if (Object.keys(nextErrors).length) { setError('Review the highlighted fields before saving.'); return; }
    setSaving(true);
    try { await onSave(next, rule?.id); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save. Your changes are still here.'); }
    finally { setSaving(false); }
  }

  async function checkIssues() {
    const next = submission();
    const nextErrors = validateRule(next);
    setErrors(current => ({ ...current, jql: nextErrors.jql, filterId: nextErrors.filterId }));
    setMatchMessage('');
    if (nextErrors.jql || nextErrors.filterId) return;
    setChecking(true);
    try { const count = await onCheckIssues(next.jql); setMatchMessage(`${count.toLocaleString()} matching Jira issues.`); }
    catch (reason) { setMatchMessage(reason instanceof Error ? reason.message : 'Unable to check matching issues.'); }
    finally { setChecking(false); }
  }

  return <div className="rule-form">
    <div className="form-heading"><div><h2>{rule ? 'Edit archival rule' : 'Create archival rule'}</h2><p>Configure what Jira data Archive Vault should archive and when it should run.</p></div></div>
    {error && <div className="message error"><span>{error}</span></div>}

    <Field id="projects" label="Projects *" error={errors.projects} className="form-row">
      <ProjectPicker id="projects" projects={catalog.projects} selectedIds={draft.projectIds}
        onChange={projectIds => update({ projectIds })} className="form-project-picker"
        invalid={Boolean(errors.projects)} describedBy={errors.projects ? 'projects-error' : undefined}/>
    </Field>

    <section className="form-row form-group" aria-labelledby="schedule-heading"><h3 id="schedule-heading" className="field-label">When *</h3><div className="field-content"><div className="form-grid three">
      <Field id="frequency" label="Frequency" error={errors.frequency}><SelectField id="frequency" value={draft.frequency} options={choices('daily', 'weekly', 'monthly')} onChange={frequency => update({ frequency })}/></Field>
      <Field id="time" label="Run at" error={errors.time}><input id="time" type="time" value={draft.time} onChange={event => update({ time: event.target.value })}/></Field>
      <Field id="timezone" label="Timezone" error={errors.timezone}><SelectField id="timezone" value={draft.timezone} options={zones} onChange={timezone => update({ timezone })}/></Field>
    </div>
    {draft.frequency === 'weekly' && <Field id="weekdays" label="Days of the week *" error={errors.weekdays}><select id="weekdays" multiple value={draft.weekdays.map(String)} onChange={event => update({ weekdays: Array.from(event.target.selectedOptions, option => Number(option.value)) })}>{weekdayNames.map((label, index) => <option key={label} value={index}>{label}</option>)}</select></Field>}
    {draft.frequency === 'monthly' && <Field id="monthDay" label="Day of month *" error={errors.monthDay}><input id="monthDay" type="number" min="1" max="31" value={draft.monthDay} onChange={event => update({ monthDay: Number(event.target.value) })}/></Field>}</div></section>

    <section className="form-row form-group" aria-labelledby="issues-heading"><h3 id="issues-heading" className="field-label">Issues to archive *</h3><div className="field-content"><div className="form-grid two">
      <Field id="selection" label="Selection method" error={errors.selection}><SelectField id="selection" value={draft.selection} options={[{ label: 'Saved Jira filter', value: 'filter' }, { label: 'JQL query', value: 'jql' }]} onChange={selection => update({ selection, filterId: '', jql: '' })}/></Field>
      {draft.selection === 'filter'
        ? <Field id="filter" label="Saved filter" error={errors.filterId}><SelectField id="filter" value={draft.filterId} placeholder="Choose a Jira filter" options={catalog.filters.map(filter => ({ label: filter.name, value: filter.id }))} onChange={filterId => update({ filterId, jql: catalog.filters.find(filter => filter.id === filterId)?.jql ?? '' })}/></Field>
        : <Field id="jql" label="JQL query" error={errors.jql}><textarea id="jql" rows={3} value={draft.jql} onChange={event => update({ jql: event.target.value })}/></Field>}
    </div><div className="inline-action"><button className="button subtle" disabled={checking} onClick={() => void checkIssues()}>{checking ? 'Checking…' : 'Check matching issues'}</button>{matchMessage && <span>{matchMessage}</span>}</div></div></section>

    <div className="form-grid two">
      <Field id="exportPath" label="Archive destination *" help="Enter zip for a browser download or a Confluence page URL for reviewed publication. Automatic local delivery requires the paired Windows folder. Other paths are save hints only. Each run creates a complete ZIP for 24 hours. Maximum 50 issues and 10 MiB before compression." error={errors.exportPath}><input id="exportPath" aria-describedby="exportPath-help" placeholder="C:\Archives, \\server\share, /mnt/archive or https://…" value={draft.exportPath} onChange={event => update({ exportPath: event.target.value })}/></Field>
      <Field id="attachmentHandling" label="Attachment handling *" error={errors.attachmentHandling}><SelectField id="attachmentHandling" value={draft.attachmentHandling} options={[{ label: 'Export attachments', value: 'export' }, { label: 'Do not export attachments', value: 'skip' }]} onChange={attachmentHandling => update({ attachmentHandling })}/></Field>
      <Field id="metadataField" label="Metadata custom field" error={errors.metadataField}><SelectField id="metadataField" value={draft.metadataField} placeholder="Select a Jira custom field" options={catalog.metadataFields.map(field => ({ label: field.name, value: field.id }))} onChange={metadataField => update({ metadataField })}/></Field>
      <Field id="description" label="Description *" error={errors.description}><textarea id="description" rows={3} value={draft.description} onChange={event => update({ description: event.target.value })}/></Field>
    </div>

    <div className="form-grid two" style={{ margin: '8px 0 22px' }}>
      <label className="toggle-row"><span>Export issue history</span><input type="checkbox" checked={draft.exportIssueHistory} onChange={event => update({ exportIssueHistory: event.target.checked })}/></label>
      <p>Full snapshot • Jira originals stay in place.</p>
    </div>

    <div className="form-actions"><button className="button" disabled={saving} onClick={onCancel}>Cancel</button><button className="button primary" disabled={saving} onClick={() => void save()}>{saving ? 'Saving…' : rule ? 'Save changes' : 'Create'}</button></div>
  </div>;
}
