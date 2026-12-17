const ignoredFields = new Set(['ruleId', 'displayId', 'schemaVersion', 'revision', 'createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'deletedAt']);
const ruleChangeActions = new Map([
  ['Create', 'create'],
  ['Edit', 'update'],
  ['Enable', 'update'],
  ['Disable', 'update'],
  ['Full export consumed', 'update'],
  ['Delete', 'delete'],
]);

function display(value) {
  if (value === undefined) return '—';
  return typeof value === 'string' ? value || '—' : JSON.stringify(value);
}

export function createAuditEvent(action, rule, previous, actorAccountId, occurredAt, eventId) {
  const fields = Object.keys(rule).filter(field => !ignoredFields.has(field));
  const changes = fields
    .filter(field => action === 'Delete' || action === 'Create' || JSON.stringify(previous?.[field]) !== JSON.stringify(rule[field]))
    .map(field => ({
      field,
      previous: action === 'Create' ? '—' : display(previous?.[field]),
      next: action === 'Delete' ? '—' : display(rule[field]),
    }));

  return {
    eventId,
    ruleId: rule.ruleId,
    ruleDisplayId: rule.displayId,
    ruleName: rule.name,
    projectIds: [...rule.projectIds],
    action,
    actorAccountId,
    occurredAt,
    changedFields: changes.map(change => change.field),
    changes,
  };
}

/** Operational run events belong in Process Log, not the rule-change audit. */
export function isRuleChangeAudit(audit) {
  return ruleChangeActions.has(audit?.action);
}

export function auditToDto(audit, author = audit.actorAccountId) {
  return {
    id: audit.eventId,
    at: audit.occurredAt,
    author,
    ruleId: audit.ruleId,
    ...(Number.isSafeInteger(audit.ruleDisplayId) && audit.ruleDisplayId > 0 ? { ruleDisplayId: audit.ruleDisplayId } : {}),
    ruleName: audit.ruleName,
    projectIds: audit.projectIds,
    action: ruleChangeActions.get(audit.action) ?? audit.action,
    changes: audit.changes,
  };
}
