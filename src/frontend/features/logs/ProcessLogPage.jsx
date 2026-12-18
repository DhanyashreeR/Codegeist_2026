import {Ask} from '../Assistant.jsx';
function recovery(entry){
 const text=String(entry.error||'');
 if(entry.delivery?.delivered===false)return 'Check the paired folder and Windows helper. Download the ZIP before expiry.';
 if(/10 MiB|50 issues|exceeds/i.test(text))return 'Split the filter into smaller batches or skip attachment files.';
 if(/403|permission|unauthorized|access/i.test(text))return 'Check project permissions for the user who ran this export.';
 if(/rule changed|disabled/i.test(text))return 'Open the latest rule and verify it is enabled.';
 return 'Review the rule and try a dry run before exporting again.';
}
import { ArchiveActions } from "../../components/ArchiveActions.jsx";
import React, { useEffect, useMemo, useState } from 'react';
import { duration, logDate } from '../../domain/log-format.js';
import { ProjectPicker } from '../../components/ProjectPicker.jsx';

const displayStatus = status => status === 'Succeeded' ? 'Success' : status;
const DETAIL_PAGE_SIZE = 25;

function displaySpecialId(item) {
  const value = String(item.specialId ?? '').trim();
  // Older executions may contain serialized Jira Assets references. They are
  // internal identifiers rather than the configured business Special ID.
  return !value || value.startsWith('{') || value.startsWith('[') ? item.issueKey : value;
}

function GeneralDetails({ entry }) {
  return <dl className="execution-general">
    <div><dt>Start time (on server):</dt><dd>{entry.startedAt || '—'}</dd></div>
    <div><dt>End time (on server):</dt><dd>{entry.endedAt || 'In progress'}</dd></div>
    <div><dt>JQL query:</dt><dd>{entry.jql || '—'}</dd></div>
    <div><dt>Execution mode:</dt><dd>{entry.dryRun ? 'Dry run (no changes)' : 'Archive run'}</dd></div>
    <div><dt>Rule destination</dt><dd>{entry.destination || '—'}</dd></div>
    {entry.delivery && <div><dt>Local delivery</dt><dd>{entry.delivery.delivered ? entry.destination+' / Run-'+entry.id+' · '+logDate(entry.delivery.at) : 'Copy failed. The Windows helper will retry while the ZIP is available.'}</dd></div>}
    <div><dt>Verified output</dt><dd>{entry.dryRun ? 'Preview only' : entry.packageLocation || '—'}</dd></div>
    {entry.notification && <div><dt>Error email</dt><dd>{entry.notification}</dd></div>}
    {(entry.status==='Failed'||entry.delivery?.delivered===false)&&<div><dt>Next step</dt><dd>{recovery(entry)} <Ask label="Explain failure" prompt={'Check the failed Archiva execution '+entry.id+' and suggest a fix. If absent from recent failures, say so.'}/></dd></div>}
    {entry.errorDetails?.length > 0 && <div><dt>Failure details</dt><dd>{entry.errorDetails.join(' • ')}</dd></div>}
    <div><dt>Total issues found:</dt><dd>{entry.found ?? 0}</dd></div>
    <div><dt>Issues processed:</dt><dd>{entry.processed ?? 0}</dd></div>
    <div><dt>Issues archived:</dt><dd>{entry.archived ?? 0}</dd></div>
    <div><dt>Issues skipped:</dt><dd>{entry.skipped ?? 0}</dd></div>
    <div><dt>Issues failed:</dt><dd>{entry.failed ?? 0}</dd></div>
    <div><dt>Attachments downloaded:</dt><dd>{entry.exported ?? 0}</dd></div>
    <div><dt>Error entries:</dt><dd>{entry.errors ?? 0}</dd></div>
  </dl>;
}

function IssueDetails({ state }) {
  const [page, setPage] = useState(1);
  const items = state?.items ?? [];
  const sorted = useMemo(() => [...items].sort((left, right) => left.issueKey.localeCompare(right.issueKey, undefined, { numeric: true })), [items]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / DETAIL_PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageItems = sorted.slice((currentPage - 1) * DETAIL_PAGE_SIZE, currentPage * DETAIL_PAGE_SIZE);
  useEffect(() => setPage(1), [items]);

  if (!state || state.loading) return <p className="execution-detail-message">Loading issue details…</p>;
  if (state.error) return <p className="execution-detail-message error-text">{state.error}</p>;
  if (!items.length) return <p className="execution-detail-message">No issue-level details were recorded for this execution.</p>;
  return <><div className="table-scroll"><table className="execution-issue-table"><thead><tr><th>Jira issue key</th><th>Issue updated date</th><th>Special ID for metadata</th><th>Directory</th><th>Status</th></tr></thead><tbody>
    {pageItems.map((item, index) => <tr key={`${item.issueKey}-${index}`}><td>{item.issueKey}</td><td>{item.updatedAt ? logDate(item.updatedAt) : '—'}</td><td>{displaySpecialId(item)}</td><td>{item.directory || '—'}</td><td><span className={`issue-detail-status ${item.status.toLowerCase().replaceAll(' ', '-')}`} title={item.status}>{item.status === 'Archived' ? '✓' : item.status === 'Failed' ? '!' : item.status === 'Skipped' ? '–' : '○'}</span></td></tr>)}
  </tbody></table></div><div className="table-footer issue-detail-footer"><span>{items.length} issue{items.length === 1 ? '' : 's'}</span><div className="pagination"><button aria-label="Previous issue page" disabled={currentPage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>‹</button><span>{currentPage}</span><button aria-label="Next issue page" disabled={currentPage >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>›</button></div></div></>;
}

export function ProcessLogPage({ entries, catalog, loadDetails }) {
  const [projectIds, setProjectIds] = useState([]);
  const [expandedId, setExpandedId] = useState(null);
  const [detailTab, setDetailTab] = useState('general');
  const [issueDetails, setIssueDetails] = useState({});
  const visible = useMemo(() => entries.filter(entry => !projectIds.length || projectIds.some(id => (entry.projectIds ?? []).includes(id))), [entries, projectIds]);
  const lastSuccessful = useMemo(() => visible
    .filter(entry => entry.status === 'Succeeded' && !entry.dryRun)
    .sort((left, right) => String(right.endedAt || right.startedAt).localeCompare(String(left.endedAt || left.startedAt)))[0], [visible]);

  function toggle(entryId) {
    setExpandedId(current => current === entryId ? null : entryId);
    setDetailTab('general');
  }

  async function showIssueDetails(entry) {
    setDetailTab('details');
    if (issueDetails[entry.id]) return;
    setIssueDetails(current => ({ ...current, [entry.id]: { loading: true, items: [] } }));
    try {
      const items = await loadDetails(entry.id);
      setIssueDetails(current => ({ ...current, [entry.id]: { loading: false, items } }));
    } catch (error) {
      setIssueDetails(current => ({ ...current, [entry.id]: { loading: false, items: [], error: error instanceof Error ? error.message : 'Unable to load issue details.' } }));
    }
  }

  return <section className="log-card"><h1>Process log</h1>
    <ProjectPicker className="wide-select" projects={catalog.projects} selectedIds={projectIds} onChange={setProjectIds}/>
    <section className="execution-summary" aria-label="Last successful execution">
      <h2>Last successful run</h2>
      {lastSuccessful
        ? <dl className="execution-summary-grid">
          <div><dt>Completed</dt><dd>{logDate(lastSuccessful.endedAt || lastSuccessful.startedAt)}</dd></div>
          <div><dt>Rule</dt><dd>{lastSuccessful.ruleName || lastSuccessful.ruleId}</dd></div>
          <div><dt>Issues</dt><dd>{lastSuccessful.found ?? 0} found · {lastSuccessful.archived ?? 0} archived · {lastSuccessful.failed ?? 0} failed</dd></div>
          <div><dt>Duration</dt><dd>{duration(lastSuccessful)}</dd></div>
          <div className="execution-summary-package"><dt>Package</dt><dd>{lastSuccessful.packageLocation || lastSuccessful.runDirectory || '—'}</dd></div>
        </dl>
        : <p>No successful Forge execution has been recorded for the selected projects.</p>}
    </section>
    <div className="table-scroll"><table className="process-log-table"><thead><tr><th aria-label="Expand details"/><th>Date</th><th>Rule ID</th><th>Status</th><th>Duration</th></tr></thead><tbody>
      {!visible.length && <tr><td colSpan={5} className="empty">{entries.length ? 'No executions match the selected projects.' : 'No Forge execution logs have been recorded yet.'}</td></tr>}
      {visible.map(entry => {
        const expanded = expandedId === entry.id;
        return <React.Fragment key={entry.id}>
          <tr className={expanded ? 'expanded' : ''}>
            <td className="expand-cell"><button className="expand-button" aria-label={`${expanded ? 'Collapse' : 'Expand'} execution ${entry.id}`} aria-expanded={expanded} onClick={() => toggle(entry.id)}>{expanded ? '⌄' : '›'}</button></td>
            <td>{logDate(entry.startedAt)}</td>
            <td>{entry.ruleDisplayId ?? entry.ruleId}</td>
            <td><span className={`status ${String(entry.status).toLowerCase()}`}>{entry.delivery?.delivered ? 'Saved locally' : entry.delivery ? 'Delivery failed' : entry.packageLocation?.startsWith('Forge ZIP') ? 'ZIP generated' : displayStatus(entry.status)}{entry.dryRun ? ' · Dry run' : ''}</span></td>
            <td>{duration(entry)}</td>
          </tr>
          {expanded && <tr className="process-detail-row"><td colSpan={5}><div className="execution-dropdown">
            <nav className="execution-detail-tabs" aria-label="Execution details">
              <button className={detailTab === 'general' ? 'active' : ''} onClick={() => setDetailTab('general')}>General</button>
              <button className={detailTab === 'details' ? 'active' : ''} onClick={() => void showIssueDetails(entry)}>Details</button>
            </nav>
            <div className="execution-detail-content">{detailTab === 'general' ? <><GeneralDetails entry={entry}/><ArchiveActions entry={entry}/></> : <IssueDetails state={issueDetails[entry.id]}/>}</div>
          </div></td></tr>}
        </React.Fragment>;
      })}
    </tbody></table></div>
  </section>;
}
