import { AutomationSettings } from "../../components/ArchiveActions.jsx";
import React, { useEffect, useMemo, useState } from 'react';
import { normalizeConfiguration, validateConfiguration } from '../../../shared/domain/configuration.js';
import { ProjectPicker } from '../../components/ProjectPicker.jsx';
import { csvText, logDate } from '../../domain/log-format.js';

const fields = [
  ['fileSharePath', 'Default archive destination', 'text', 'Use zip or a Confluence page URL. The Windows helper saves matching exports to its paired folder. Other paths are save hints only.'],
  ['technicalUser', 'Technical user email', 'email', 'Legacy value. Forge uses Jira permissions.'],
  ['recentExecutionCount', 'Number of last executions to show', 'number', 'Controls the status indicators shown for each rule in the overview.'],
  ['errorMailRecipients', 'Error mail recipients', 'text', 'Comma-separated recipients for failed runs. Requires a Jira Automation incoming webhook and Send email action.'],
  ['adminGroups', 'Archive Vault global admin groups', 'text', 'Comma-separated Jira group names whose members may manage all Archive Vault rules. When empty, Jira Site Admins are used.'],
  ['auditRetentionDays', 'Delete audit entries older than (days)', 'number', 'Retention policy value for audit-history maintenance.'],
  ['allowedJiraBaseUrl', 'Run rules only for this Jira Base URL', 'url', 'Legacy setting.'],
];

const uiFields = [
  ['helpUrl', 'Help URL', 'url', 'Optional HTTPS link to user help.'],
  ['documentationUrl', 'Documentation URL', 'url', 'Optional HTTPS link to administrator documentation.'],
];

const textValue = (draft, name) => Array.isArray(draft[name]) ? draft[name].join(', ') : draft[name] ?? '';

function ConfigurationField({ draft, errors, definition, onChange }) {
  const [name, label, type, help] = definition;
  return <label className="configuration-row">
    <span className="configuration-label">{label}</span>
    <span className="configuration-control">
      <input type={type} value={textValue(draft, name)} min={type === 'number' ? 1 : undefined} aria-invalid={Boolean(errors[name])} onChange={event => onChange(name, type === 'number' ? event.target.valueAsNumber : event.target.value)}/>
      <span className="field-help" style={{display:"block",fontSize:12}}>{help}</span>
      {errors[name] && <small>{errors[name]}</small>}
    </span>
  </label>;
}

function exportConfigurationAudit(rows) {
  const csvRows = [['Date', 'Author', 'Changed property', 'Old value', 'New value'], ...rows.map(row => [logDate(row.at), row.author, row.field, row.previous, row.next])];
  const url = URL.createObjectURL(new Blob([csvText(csvRows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'aca-global-settings-audit-log.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function ConfigurationAuditLog({ entries }) {
  const rows = useMemo(() => entries.flatMap(entry => (entry.changes ?? []).map((change, index) => ({
    id: `${entry.id}-${change.field}-${index}`,
    at: entry.at,
    author: entry.author,
    ...change,
  }))), [entries]);
  return <section className="configuration-card configuration-audit-card">
    <div className="configuration-audit-heading"><h1>Global settings audit log</h1><button type="button" className="button" disabled={!rows.length} onClick={() => exportConfigurationAudit(rows)}>Export</button></div>
    <div className="table-scroll"><table className="configuration-audit-table"><thead><tr><th>Date</th><th>Author</th><th>Changed property</th><th>Old value</th><th>New value</th></tr></thead><tbody>
      {!rows.length && <tr><td colSpan={5} className="empty">No global settings changes have been recorded yet.</td></tr>}
      {rows.map(row => <tr key={row.id}><td>{logDate(row.at)}</td><td>{row.author}</td><td>{row.field}</td><td>{row.previous}</td><td>{row.next}</td></tr>)}
    </tbody></table></div>
  </section>;
}

export function ConfigurationPage({ configuration, rules = [], auditEntries = [], busy, onSave }) {
  const [draft, setDraft] = useState(configuration);
  const [submitted, setSubmitted] = useState(false);
  const [tab, setTab] = useState('settings');
  useEffect(() => setDraft(configuration), [configuration]);
  const normalized = useMemo(() => normalizeConfiguration(draft), [draft]);
  const errors = useMemo(() => validateConfiguration(normalized), [normalized]);
  const update = (name, value) => setDraft(current => ({ ...current, [name]: value }));

  async function submit(event) {
    event.preventDefault();
    setSubmitted(true);
    if (Object.keys(errors).length) return;
    const saved = await onSave({ ...normalized, revision: configuration.revision });
    if (saved) setSubmitted(false);
  }

  return <main className="configuration-background">
    <nav className="configuration-tabs" aria-label="Configuration pages">
      <button type="button" className={tab === 'settings' ? 'active' : ''} onClick={() => setTab('settings')}>Global settings</button>
      <button type="button" className={tab === 'audit' ? 'active' : ''} onClick={() => setTab('audit')}>Global settings audit log</button>
    </nav>
    {tab === 'audit' ? <ConfigurationAuditLog entries={auditEntries}/> : <form className="configuration-card" onSubmit={submit}>
    <div className="configuration-heading"><div><h1>Archive Vault Plugin – Configuration</h1></div>{configuration.updatedAt && <small>Last saved {new Date(configuration.updatedAt).toLocaleString()}</small>}</div>

    <fieldset className="configuration-section"><legend>Destinations and execution</legend><p>Forge runs without a local worker. Dry run previews matches. Manual and scheduled runs prepare ZIPs for 24 hours. Open Process Log to download or attach a ZIP to Confluence.</p>
      {fields.slice(0, 1).map(definition => <ConfigurationField key={definition[0]} draft={draft} errors={submitted ? errors : {}} definition={definition} onChange={update}/>)}
      <label className="configuration-row"><span className="configuration-label">Enable manual rule execution</span><span className="configuration-control compact"><input className="configuration-toggle" type="checkbox" checked={draft.manualRuleExecutionEnabled} onChange={event => update('manualRuleExecutionEnabled', event.target.checked)}/></span></label>
      <label className="configuration-row"><span className="configuration-label">Enable dry-run execution</span><span className="configuration-control compact"><input className="configuration-toggle" type="checkbox" checked={draft.dryRunExecutionEnabled} onChange={event => update('dryRunExecutionEnabled', event.target.checked)}/></span></label>
      {fields.slice(2, 4).map(definition => <ConfigurationField key={definition[0]} draft={draft} errors={submitted ? errors : {}} definition={definition} onChange={update}/>)}
      <label className="configuration-row">
        <span className="configuration-label">Rules for robustness check</span>
        <span className="configuration-control">
          <ProjectPicker
            projects={rules}
            selectedIds={draft.robustnessRuleIds ?? []}
            onChange={value => update('robustnessRuleIds', value)}
            invalid={Boolean(submitted && errors.robustnessRuleIds)}
            placeholder="Select robustness rule/s"
            inputLabel="Select robustness rules"
            availableLabel="Available Archive Vault rules"
            emptyLabel="No Archive Vault rules available"
            itemLabel={rule => `${rule.name || 'Unnamed rule'} (${rule.displayId ?? rule.id})`}
          />
          {submitted && errors.robustnessRuleIds && <small>{errors.robustnessRuleIds}</small>}
        </span>
      </label>
      {fields.slice(4,6).map(definition => <ConfigurationField key={definition[0]} draft={draft} errors={submitted ? errors : {}} definition={definition} onChange={update}/>)}
    </fieldset>

    <AutomationSettings/>
    <fieldset className="configuration-section"><legend>UI</legend>
      {uiFields.map(definition => <ConfigurationField key={definition[0]} draft={draft} errors={submitted ? errors : {}} definition={definition} onChange={update}/>)}
      <div className="configuration-links">{normalized.helpUrl && !errors.helpUrl && <a className="button" href={normalized.helpUrl} target="_blank" rel="noreferrer">Open help</a>}{normalized.documentationUrl && !errors.documentationUrl && <a className="button" href={normalized.documentationUrl} target="_blank" rel="noreferrer">Open documentation</a>}</div>
    </fieldset>

    <div className="configuration-actions"><button className="button primary" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save configuration'}</button></div>
    </form>}
  </main>;
}
