import { kvs, WhereConditions } from '@forge/kvs';

/**
 * @typedef {Object} RuleRecord
 * @property {string} ruleId
 * @property {number} [displayId]
 * @property {string} [name]
 * @property {string[]} [projectIds]
 * @property {string} [deletedAt]
 */

/**
 * @typedef {Object} AuditEvent
 * @property {string|number} occurredAt
 * @property {string} eventId
 * @property {string} [ruleId]
 * @property {string} [ruleName]
 */

const RULE_PREFIX = 'aca:rule:';
const AUDIT_PREFIX = 'aca:audit:';
const DISPLAY_ID_COUNTER_KEY = 'aca:rule-display-id:counter';
const PAGE_SIZE = 100;

/** @param {string} ruleId */
export const ruleKey = ruleId => `${RULE_PREFIX}${ruleId}`;

/** @param {{ occurredAt: string|number, eventId: string }} audit */
// eventId is globally unique. Keeping it as the complete suffix makes an
// idempotent retry address the same audit record even if its timestamp differs.
export const auditKey = audit => `${AUDIT_PREFIX}${audit.eventId}`;

/** @param {string} ruleId */
export async function getRule(ruleId) {
  return kvs.get(ruleKey(ruleId));
}

/**
 * @param {string} prefix
 * @param {string|undefined} [cursor]
 */
async function queryPage(prefix, cursor) {
  let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(PAGE_SIZE);
  if (cursor) query = query.cursor(cursor);
  return query.getMany();
}

function validDisplayId(value) {
  return Number.isSafeInteger(value) && value > 0;
}

/**
 * Load every rule record, including soft-deleted rules. Deleted rule numbers
 * remain reserved so a number is never silently reassigned to another rule.
 */
async function listAllRuleRecords() {
  const rules = [];
  let cursor;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await queryPage(RULE_PREFIX, cursor);
    rules.push(...page.results.map(result => result.value));
    cursor = page.nextCursor;
    if (!cursor) return rules;
  }
  throw new Error('Archive Vault rule-number migration exceeded the pagination safety limit.');
}

/**
 * Assign stable, DC-style numeric display IDs to records created before this
 * field existed. The UUID remains the real storage and integration identity.
 */
export async function ensureRuleDisplayIds() {
  const rules = await listAllRuleRecords();
  const used = new Set(rules.map(rule => rule.displayId).filter(validDisplayId));
  const missing = rules
    .filter(rule => !validDisplayId(rule.displayId))
    .sort((left, right) => String(left.createdAt ?? '').localeCompare(String(right.createdAt ?? '')) || left.ruleId.localeCompare(right.ruleId));
  let candidate = 1;
  const updated = [];
  for (const rule of missing) {
    while (used.has(candidate)) candidate += 1;
    const migrated = { ...rule, displayId: candidate };
    updated.push(migrated);
    used.add(candidate);
    candidate += 1;
  }

  // Forge KVS transactions accept at most 25 operations. Migration writes are
  // intentionally chunked and idempotent so a retry safely continues.
  for (let offset = 0; offset < updated.length; offset += 25) {
    let transaction = kvs.transact();
    for (const rule of updated.slice(offset, offset + 25)) transaction = transaction.set(ruleKey(rule.ruleId), rule);
    await transaction.execute();
  }

  const assigned = new Map([...rules.filter(rule => validDisplayId(rule.displayId)), ...updated].map(rule => [rule.ruleId, rule.displayId]));
  const maximum = Math.max(0, ...assigned.values());
  const storedCounter = await kvs.get(DISPLAY_ID_COUNTER_KEY);
  if (maximum > 0 && (!validDisplayId(storedCounter) || storedCounter < maximum)) await kvs.set(DISPLAY_ID_COUNTER_KEY, maximum);
  return assigned;
}

/** Reserve the next human-readable rule number. Gaps are acceptable. */
export async function allocateRuleDisplayId() {
  await ensureRuleDisplayIds();
  const current = await kvs.get(DISPLAY_ID_COUNTER_KEY);
  const next = validDisplayId(current) ? current + 1 : 1;
  await kvs.set(DISPLAY_ID_COUNTER_KEY, next);
  return next;
}

/** @param {string|undefined} [cursor] */
export async function listRulePage(cursor) {
  const page = await queryPage(RULE_PREFIX, cursor);
  const requiresMigration = page.results.some(result => !validDisplayId(result.value.displayId));
  const displayIds = requiresMigration ? await ensureRuleDisplayIds() : new Map();
  return {
    items: page.results
      .map(result => ({ ...result.value, displayId: result.value.displayId ?? displayIds.get(result.value.ruleId) }))
      .filter(rule => !rule.deletedAt),
    nextCursor: page.nextCursor,
  };
}

/** @param {string|undefined} [cursor] */
export async function listAuditPage(cursor) {
  const page = await queryPage(AUDIT_PREFIX, cursor);
  return { items: page.results.map(result => result.value), nextCursor: page.nextCursor };
}

// Rule state and its corresponding audit event must either both persist or
// both fail. This transaction is the consistency boundary for Step 2.
/**
 * @param {RuleRecord} rule
 * @param {AuditEvent} audit
 */
export async function persistRuleChange(rule, audit) {
  await kvs.transact().set(ruleKey(rule.ruleId), rule).set(auditKey(audit), audit).execute();
}

export function auditIsOlderThan(audit, cutoff) {
  const occurredAt = Date.parse(String(audit?.occurredAt ?? ''));
  return Number.isFinite(occurredAt) && occurredAt < cutoff.getTime();
}

/** Delete audit records older than the supplied UTC cutoff. */
export async function deleteAuditOlderThan(cutoff) {
  const keys = [];
  let cursor;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await queryPage(AUDIT_PREFIX, cursor);
    for (const result of page.results) {
      if (auditIsOlderThan(result.value, cutoff)) keys.push(result.key);
    }
    cursor = page.nextCursor;
    if (!cursor) break;
    if (pageNumber === 99) throw new Error('Archive Vault audit retention exceeded the pagination safety limit.');
  }
  for (const key of keys) await kvs.delete(key);
  return keys.length;
}
