import { kvs, WhereConditions } from '@forge/kvs';

const CONFIGURATION_KEY = 'aca:configuration:global';
const CONFIGURATION_AUDIT_PREFIX = 'aca:configuration-audit:';
const PAGE_SIZE = 100;

export async function getConfiguration() {
  return kvs.get(CONFIGURATION_KEY);
}

/** @param {Record<string, any>} configuration */
export async function saveConfiguration(configuration) {
  await kvs.set(CONFIGURATION_KEY, configuration);
}

const configurationAuditKey = audit => `${CONFIGURATION_AUDIT_PREFIX}${audit.eventId}`;

/** Persist the settings and their audit event as one consistency boundary. */
export async function persistConfigurationChange(configuration, audit) {
  await kvs.transact()
    .set(CONFIGURATION_KEY, configuration)
    .set(configurationAuditKey(audit), audit)
    .execute();
}

export async function listConfigurationAuditPage(cursor) {
  let query = kvs.query().where('key', WhereConditions.beginsWith(CONFIGURATION_AUDIT_PREFIX)).limit(PAGE_SIZE);
  if (cursor) query = query.cursor(cursor);
  const page = await query.getMany();
  return { items: page.results.map(result => result.value), nextCursor: page.nextCursor };
}

export async function deleteConfigurationAuditOlderThan(cutoff) {
  const keys = [];
  let cursor;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    let query = kvs.query().where('key', WhereConditions.beginsWith(CONFIGURATION_AUDIT_PREFIX)).limit(PAGE_SIZE);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    for (const result of page.results) {
      const occurredAt = Date.parse(String(result.value?.occurredAt ?? ''));
      if (Number.isFinite(occurredAt) && occurredAt < cutoff.getTime()) keys.push(result.key);
    }
    cursor = page.nextCursor;
    if (!cursor) break;
    if (pageNumber === 99) throw new Error('Archive Vault configuration audit retention exceeded the pagination safety limit.');
  }
  for (const key of keys) await kvs.delete(key);
  return keys.length;
}
