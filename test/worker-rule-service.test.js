import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createWorkerRuleService,
  WorkerRuleConflictError,
} from '../src/backend/rules/worker-rule-service.js';

const ruleId = '11111111-1111-4111-8111-111111111111';

function storedRule(overrides = {}) {
  return {
    ruleId,
    name: 'Full export test',
    projectIds: ['10001'],
    revision: 4,
    schemaVersion: 1,
    enabled: true,
    exportAllNextRun: true,
    createdAt: '2026-11-01T10:00:00.000Z',
    createdBy: 'admin',
    updatedAt: '2026-11-01T10:00:00.000Z',
    updatedBy: 'admin',
    ...overrides,
  };
}

test('worker consumes the one-time full export flag with an audit event', async () => {
  let persisted;
  const service = createWorkerRuleService({
    repository: {
      getRule: async () => storedRule(),
      persistRuleChange: async (rule, audit) => { persisted = { rule, audit }; },
    },
    now: () => '2026-11-02T10:00:00.000Z',
    newId: () => '22222222-2222-4222-8222-222222222222',
  });
  const result = await service.consumeExportAllNextRun({ ruleId, expectedRevision: 4 });
  assert.equal(result.consumed, true);
  assert.equal(result.rule.exportAllNextRun, false);
  assert.equal(result.rule.revision, 5);
  assert.equal(persisted.rule.updatedBy, 'aca-worker');
  assert.equal(persisted.audit.action, 'Full export consumed');
  assert.deepEqual(persisted.audit.changes, [{ field: 'exportAllNextRun', previous: 'true', next: 'false' }]);
});

test('worker does not clear a newly edited full export request', async () => {
  const service = createWorkerRuleService({
    repository: {
      getRule: async () => storedRule({ revision: 5 }),
      persistRuleChange: async () => assert.fail('must not persist'),
    },
  });
  await assert.rejects(
    service.consumeExportAllNextRun({ ruleId, expectedRevision: 4 }),
    WorkerRuleConflictError,
  );
});

test('worker reset is idempotent when the flag is already clear', async () => {
  const service = createWorkerRuleService({
    repository: {
      getRule: async () => storedRule({ exportAllNextRun: false, revision: 5 }),
      persistRuleChange: async () => assert.fail('must not persist'),
    },
  });
  const result = await service.consumeExportAllNextRun({ ruleId, expectedRevision: 4 });
  assert.equal(result.consumed, false);
  assert.equal(result.rule.exportAllNextRun, false);
});

test('worker consumes only the matching manual run request', async () => {
  let persisted;
  const requestId = '22222222-2222-4222-8222-222222222222';
  const service = createWorkerRuleService({
    repository: {
      getRule: async () => storedRule({ manualRunRequest: { id: requestId, dryRun: false } }),
      persistRuleChange: async (rule, audit) => { persisted = { rule, audit }; },
    },
    now: () => '2026-11-02T10:00:00.000Z',
    newId: () => '33333333-3333-4333-8333-333333333333',
  });
  const result = await service.consumeManualRun({ ruleId, requestId });
  assert.equal(result.consumed, true);
  assert.equal(result.rule.manualRunRequest, undefined);
  assert.equal(persisted.audit.action, 'Manual run consumed');
  await assert.rejects(
    createWorkerRuleService({ repository: { getRule: async () => storedRule({ manualRunRequest: { id: requestId } }) } })
      .consumeManualRun({ ruleId, requestId: '44444444-4444-4444-8444-444444444444' }),
    WorkerRuleConflictError,
  );
});
