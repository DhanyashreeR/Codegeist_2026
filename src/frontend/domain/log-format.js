export function logDate(value) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit',
  });
}
export function duration(entry) {
  const seconds = entry.durationSeconds ?? (entry.endedAt ? (Date.parse(entry.endedAt) - Date.parse(entry.startedAt)) / 1000 : undefined);
  return Number.isFinite(seconds) && seconds >= 0 ? `${seconds.toFixed(2)} s` : entry.status === 'Running' ? 'In progress' : '—';
}
export function processDetails(entry) {
  const counters = [
    [entry.found ?? entry.issues, 'found'], [entry.processed, 'processed'], [entry.archived, 'archived'],
    [entry.skipped, 'skipped'], [entry.failed, 'failed'], [entry.exported, 'attachments'], [entry.errors, 'errors'],
  ];
  return counters.filter(([value]) => Number.isFinite(value)).map(([value, label]) => `${value} ${label}`).join(', ') || entry.error || 'No details available';
}
export function lastExecutions(entries, ruleId, limit = 5) {
  return entries
    .filter(entry => entry.ruleId === ruleId && entry.status !== 'Running')
    .sort((left, right) => String(right.startedAt).localeCompare(String(left.startedAt)))
    .slice(0, limit);
}
export function matchesProjects(entry, selected) {
  return !selected.length || selected.some(project => (entry.projectIds ?? []).includes(project.value));
}
export function csvText(rows) {
  return rows.map(row => row.map(value => {
    const text = String(value ?? '');
    const safe = /^\s*[=+@-]|^[\t\r\n]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  }).join(',')).join('\r\n');
}
