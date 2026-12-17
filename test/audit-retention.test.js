import assert from 'node:assert/strict';
import test from 'node:test';
import { auditIsOlderThan } from '../src/backend/rules/rule-repository.js';
import { createAuditRetentionHandler, retentionCutoff } from '../src/backend/scheduled/audit-retention.js';

test('audit retention uses whole UTC days and only removes older records', () => {
  const now = new Date('2026-11-04T12:00:00.000Z');
  const cutoff = retentionCutoff(now, 30);
  assert.equal(cutoff.toISOString(), '2026-10-05T12:00:00.000Z');
  assert.equal(auditIsOlderThan({ occurredAt: '2026-10-05T11:59:59.999Z' }, cutoff), true);
  assert.equal(auditIsOlderThan({ occurredAt: cutoff.toISOString() }, cutoff), false);
});

test('scheduled retention reads configuration and reports deletion count', async () => {
  let receivedCutoff;
  const handler = createAuditRetentionHandler({
    loadConfiguration: async () => ({ auditRetentionDays: 10 }),
    removeOlderThan: async cutoff => { receivedCutoff = cutoff; return 7; },
    removeConfigurationOlderThan: async () => 3,
    now: () => new Date('2026-11-04T00:00:00.000Z'),
    logger: { info() {} },
  });
  assert.deepEqual(await handler(), { deleted: 10, cutoff: '2026-10-25T00:00:00.000Z' });
  assert.equal(receivedCutoff.toISOString(), '2026-10-25T00:00:00.000Z');
});
