import React, { useEffect, useMemo, useRef, useState } from 'react';
import { csvText, logDate } from '../../domain/log-format.js';
import { ProjectPicker } from '../../components/ProjectPicker.jsx';

const PAGE_SIZE = 25;

function exportAudit(entries) {
  const rows = [['Date', 'Author', 'Rule ID', 'Rule action'], ...entries.map(entry => [logDate(entry.at), entry.author, entry.ruleDisplayId ?? entry.ruleId, entry.action])];
  const url = URL.createObjectURL(new Blob([csvText(rows)], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'aca-audit-log.csv';
  link.click();
  URL.revokeObjectURL(url);
}

function FunnelIcon() {
  return <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M1 2h10L7.2 6.3v3.5L4.8 11V6.3L1 2Z"/></svg>;
}

function ColumnFilter({ label, value, onChange, placeholder, sortDirection = undefined, onSort = undefined }) {
  const root = useRef(null);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    const close = event => { if (!root.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return <th className="audit-column-heading" ref={root}><div className="audit-column-title"><span>{label}</span><span className="audit-header-controls">
    {onSort && <button type="button" className="audit-sort-button" aria-label={`Sort ${label} ${sortDirection === 'desc' ? 'ascending' : 'descending'}`} onClick={onSort}><span className={`sort-arrow up ${sortDirection === 'asc' ? 'active' : ''}`}/><span className={`sort-arrow down ${sortDirection === 'desc' ? 'active' : ''}`}/></button>}
    <button type="button" className={`audit-filter-button ${value ? 'active' : ''}`} aria-label={`Filter ${label}`} aria-expanded={open} onClick={() => { setDraft(value); setOpen(current => !current); }}><FunnelIcon/></button>
  </span></div>
    {open && <form className="audit-column-filter" onSubmit={event => { event.preventDefault(); onChange(draft.trim()); setOpen(false); }}>
      <input autoFocus aria-label={`${label} contains`} value={draft} onChange={event => setDraft(event.target.value)} placeholder={placeholder}/>
      <div><button className="button primary" type="submit">Search</button><button className="button" type="button" onClick={() => { setDraft(''); onChange(''); setOpen(false); }}>Reset</button></div>
    </form>}
  </th>;
}

export function AuditLogPage({ entries, catalog }) {
  const [projectIds, setProjectIds] = useState([]);
  const [properties, setProperties] = useState([]);
  const [columnFilters, setColumnFilters] = useState({ date: '', author: '', ruleId: '', action: '' });
  const [dateSort, setDateSort] = useState('desc');
  const [expandedId, setExpandedId] = useState(null);
  const [page, setPage] = useState(1);
  const propertyOptions = useMemo(() => [...new Set(entries.flatMap(entry => (entry.changes ?? []).map(change => change.field)))]
    .sort((left, right) => left.localeCompare(right))
    .map(field => ({ id: field, name: field })), [entries]);
  const filtered = useMemo(() => entries.filter(entry => {
    const matchesProject = !projectIds.length || projectIds.some(id => (entry.projectIds ?? []).includes(id));
    const matchesProperty = !properties.length || properties.some(field => (entry.changes ?? []).some(change => change.field === field));
    const matchesDate = !columnFilters.date || logDate(entry.at).toLowerCase().includes(columnFilters.date.toLowerCase());
    const matchesAuthor = !columnFilters.author || String(entry.author ?? '').toLowerCase().includes(columnFilters.author.toLowerCase());
    const matchesRuleId = !columnFilters.ruleId || String(entry.ruleDisplayId ?? entry.ruleId).toLowerCase().includes(columnFilters.ruleId.toLowerCase());
    const matchesAction = !columnFilters.action || entry.action.toLowerCase().includes(columnFilters.action.toLowerCase());
    return matchesProject && matchesProperty && matchesDate && matchesAuthor && matchesRuleId && matchesAction;
  }), [entries, projectIds, properties, columnFilters]);
  const visible = useMemo(() => [...filtered].sort((left, right) => {
    const difference = Date.parse(left.at) - Date.parse(right.at);
    return dateSort === 'asc' ? difference : -difference;
  }), [filtered, dateSort]);
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageEntries = visible.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
    setExpandedId(null);
  }, [entries, projectIds, properties, columnFilters, dateSort]);

  function setColumnFilter(name, value) {
    setColumnFilters(current => ({ ...current, [name]: value }));
  }

  return <section className="log-card"><h1>Rules audit log</h1><div className="log-filters audit-filters">
    <ProjectPicker projects={catalog.projects} selectedIds={projectIds} onChange={setProjectIds}/>
    <ProjectPicker projects={propertyOptions} selectedIds={properties} onChange={setProperties}
      placeholder="Select property/ies" inputLabel="Select rule properties" availableLabel="Available rule properties"
      emptyLabel="No changed properties available" itemLabel={property => property.name}/>
    <button className="button audit-export" disabled={!visible.length} onClick={() => exportAudit(visible)}>Export</button>
  </div><div className="table-scroll"><table className="audit-table"><thead><tr><th aria-label="Expand details"/>
    <ColumnFilter label="Date" value={columnFilters.date} onChange={value => setColumnFilter('date', value)} placeholder="Date or time" sortDirection={dateSort} onSort={() => setDateSort(current => current === 'desc' ? 'asc' : 'desc')}/>
    <ColumnFilter label="Author" value={columnFilters.author} onChange={value => setColumnFilter('author', value)} placeholder="Author name"/>
    <ColumnFilter label="Rule ID" value={columnFilters.ruleId} onChange={value => setColumnFilter('ruleId', value)} placeholder="Rule ID"/>
    <ColumnFilter label="Rule action" value={columnFilters.action} onChange={value => setColumnFilter('action', value)} placeholder="create, update or delete"/>
  </tr></thead><tbody>
    {!visible.length && <tr><td colSpan={5} className="empty">{entries.length ? 'No rule changes match these filters.' : 'No rule changes yet.'}</td></tr>}
    {pageEntries.map(entry => {
      const expanded = expandedId === entry.id;
      const hasChanges = Boolean(entry.changes?.length);
      return <React.Fragment key={entry.id}>
        <tr className={expanded ? 'expanded' : undefined}>
          <td className="audit-expand-cell">{hasChanges && <button className="expand-button" aria-expanded={expanded} aria-label={`${expanded ? 'Collapse' : 'Expand'} rule ${entry.ruleDisplayId ?? entry.ruleId} changes`} onClick={() => setExpandedId(expanded ? null : entry.id)}>{expanded ? '⌄' : '›'}</button>}</td>
          <td>{logDate(entry.at)}</td><td>{entry.author}</td><td>{entry.ruleDisplayId ?? entry.ruleId}</td><td>{entry.action}</td>
        </tr>
        {expanded && <tr className="audit-detail-row"><td colSpan={5}><table className="audit-change-table"><thead><tr><th>Changed property</th><th>Old value</th><th>New value</th></tr></thead><tbody>{entry.changes.map(change => <tr key={change.field}><td>{change.field}</td><td>{change.previous}</td><td>{change.next}</td></tr>)}</tbody></table></td></tr>}
      </React.Fragment>;
    })}
  </tbody></table></div>
  {visible.length > 0 && <div className="table-footer audit-table-footer"><span>{visible.length} rule change{visible.length === 1 ? '' : 's'}</span><div className="pagination"><button aria-label="Previous page" disabled={currentPage <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>‹</button><span>{currentPage}</span><button aria-label="Next page" disabled={currentPage >= pageCount} onClick={() => setPage(value => Math.min(pageCount, value + 1))}>›</button></div></div>}
  </section>;
}
