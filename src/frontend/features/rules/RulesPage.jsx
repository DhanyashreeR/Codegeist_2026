import React, { useMemo, useState } from 'react';
import { describeIssueSelection, describeSchedule } from '../../../shared/domain/rules.js';
import { Modal } from '../../components/Modal.jsx';
import { ProjectPicker } from '../../components/ProjectPicker.jsx';
import { lastExecutions, logDate } from '../../domain/log-format.js';

const headers = ['ID', 'Project(s)', 'When', 'Issues to archive', 'Export path', 'Attachment handling', 'Metadata field', 'Description', 'Last executions', 'Enabled'];
const csvCell = value => `"${String(value ?? '').replace(/"/g, '""')}"`;

function downloadCsv(rows) {
  const csv = rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'aca-rules.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function ExecutionHistory({ entries, ruleId, limit }) {
  // Select the newest runs first, then display that retained window in
  // chronological order so the latest execution is always the rightmost dot.
  const recent = [...lastExecutions(entries, ruleId, limit)].reverse();
  if (!recent.length) return 'Never run';
  return <div className="last-executions" aria-label={`${recent.length} recent executions`}>{recent.map(entry =>
    <span key={entry.id} className={`execution-dot ${entry.status.toLowerCase()}`} title={`${entry.status} · ${logDate(entry.startedAt)} · ${entry.found ?? 0} found · ${entry.archived ?? 0} archived · ${entry.failed ?? 0} failed`}>{entry.status === 'Succeeded' ? '✓' : '!'}</span>)}</div>;
}

export function RulesPage({ rules, executions = [], executionLimit = 5, catalog, busy, manualExecutionEnabled, dryRunEnabled, onCreate, onEdit, onDelete, onToggle, onRun, editorContent }) {
  const [scope, setScope] = useState('all');
  const [projectIds, setProjectIds] = useState([]);
  const [deleting, setDeleting] = useState(null);
  const [page, setPage] = useState(1);
  const visible = useMemo(() => rules
    .filter(rule => (scope === 'all' || rule.scope === scope) && (!projectIds.length || projectIds.some(id => rule.projectIds.includes(id))))
    .sort((left, right) => (left.displayId ?? Number.MAX_SAFE_INTEGER) - (right.displayId ?? Number.MAX_SAFE_INTEGER)), [rules, scope, projectIds]);
  const pageCount = Math.max(1, Math.ceil(visible.length / 10));
  const paged = visible.slice((Math.min(page, pageCount) - 1) * 10, Math.min(page, pageCount) * 10);
  const values = rule => [rule.displayId ?? rule.id, catalog.projects.filter(project => rule.projectIds.includes(project.id)).map(project => project.name).join(', '), describeSchedule(rule), describeIssueSelection(rule, catalog.filters), rule.exportPath, rule.attachmentHandling === 'export' ? 'Export attachments' : 'Do not export attachments', catalog.metadataFields.find(field => field.id === rule.metadataField)?.name ?? '—', rule.description || '—', '', rule.enabled ? 'Yes' : 'No'];

  return <main className="rules-layout">
    <section className="rules-content">
      {editorContent || <>
        <div className="toolbar"><div className="toolbar-left">
          <button className="button primary" onClick={onCreate}>Create rule</button>
          <select className="rule-scope" aria-label="Rule scope" value={scope} onChange={event => {
            setScope(event.target.value);
            setPage(1);
          }}>
            <option value="all">All rules</option>
            <option value="project">Project rules</option>
            <option value="global">Global rules</option>
          </select>
          <ProjectPicker projects={catalog.projects} selectedIds={projectIds} onChange={ids => { setProjectIds(ids); setPage(1); }}/>
        </div><button className="button" disabled={!visible.length} onClick={() => downloadCsv([headers, ...visible.map(values)])}>Export</button></div>
        <div className="table-scroll"><table><thead><tr>{headers.map(header => <th key={header}>{header}</th>)}<th>Actions</th></tr></thead><tbody>
          {!paged.length && <tr><td colSpan={11} className="empty">{rules.length ? 'No rules match the selected filters.' : 'No rules yet. Select Create rule to add your first rule.'}</td></tr>}
          {paged.map(rule => { const row = values(rule); return <tr key={rule.id}>
            {row.map((value, index) => <td key={headers[index]}>{index === 0
              ? <span className="rule-id">{value}</span>
              : index === 8 ? <ExecutionHistory entries={executions} ruleId={rule.id} limit={executionLimit}/>
              : index === 9 ? <label className="switch"><input type="checkbox" checked={rule.enabled} disabled={busy} onChange={() => void onToggle(rule)}/><span/></label>
              : value}</td>)}
            <td className="actions-cell"><div className="rule-actions">
              <button disabled={busy} onClick={() => onEdit(rule)}>Edit</button>
              {manualExecutionEnabled && <button disabled={busy || !rule.enabled || Boolean(rule.manualRunRequest)} onClick={() => void onRun(rule, false)}>{rule.manualRunRequest ? 'Run pending' : 'Manual run'}</button>}
              {manualExecutionEnabled && dryRunEnabled && <button disabled={busy || !rule.enabled || Boolean(rule.manualRunRequest)} onClick={() => void onRun(rule, true)}>Dry run</button>}
              <button className="danger-link" disabled={busy} onClick={() => setDeleting(rule)}>Delete</button>
            </div></td>
          </tr>; })}
        </tbody></table></div>
        <div className="table-footer"><div className="pagination"><button disabled={page <= 1} onClick={() => setPage(value => value - 1)}>‹</button><span>{Math.min(page, pageCount)}</span><button disabled={page >= pageCount} onClick={() => setPage(value => value + 1)}>›</button></div></div>
      </>}
    </section>
    {deleting && <Modal title="Delete rule?" onClose={() => { if (!busy) setDeleting(null); }} footer={<><button className="button" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button><button className="button danger" disabled={busy} onClick={async () => { if (await onDelete(deleting)) setDeleting(null); }}>Delete rule</button></>}><p>Remove <strong>{deleting.name}</strong> (rule {deleting.displayId ?? deleting.id}) from active rules? Its audit history will be retained.</p></Modal>}
  </main>;
}
