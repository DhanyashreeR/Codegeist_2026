const ignoredFields = new Set(['schemaVersion', 'revision', 'updatedAt', 'updatedBy']);

/** @param {unknown} value */
function display(value) {
  if (value === undefined || value === null || value === '') return '—';
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—';
  return typeof value === 'object' ? JSON.stringify(value) : String(value);
}

/**
 * Build a field-level audit event containing business settings only.
 *
 * @param {Record<string, unknown>} previous
 * @param {Record<string, unknown>} next
 * @param {string} actorAccountId
 * @param {string} occurredAt
 * @param {string} eventId
 */
export function createConfigurationAudit(previous, next, actorAccountId, occurredAt, eventId) {
  const changes = Object.keys(next)
    .filter(field => !ignoredFields.has(field))
    .filter(field => JSON.stringify(previous?.[field]) !== JSON.stringify(next[field]))
    .map(field => ({ field, previous: display(previous?.[field]), next: display(next[field]) }));

  return {
    eventId,
    actorAccountId,
    occurredAt,
    changedFields: changes.map(change => change.field),
    changes,
  };
}

/**
 * @param {{ eventId: string, occurredAt: string, actorAccountId: string, changes?: unknown[] }} audit
 */
export function configurationAuditToDto(audit) {
  return {
    id: audit.eventId,
    at: audit.occurredAt,
    author: audit.actorAccountId,
    changes: Array.isArray(audit.changes) ? audit.changes : [],
  };
}
