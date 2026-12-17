import assert from 'node:assert/strict';
import test from 'node:test';
import { createExecutionService } from '../src/backend/executions/execution-service.js';

const EXECUTION_ID = '33333333-3333-4333-8333-333333333333';
const RULE_ID = '11111111-1111-4111-8111-111111111111';
const STARTED = '2026-09-23T13:25:00.000Z';
const ENDED = '2026-09-23T13:25:07.500Z';
const globalAccess = { accountId: 'admin', isGlobalAdmin: true, isSiteAdmin: true, administeredProjectIds: new Set() };

function harness({ authorize, saveExecution } = {}) {
  const records = new Map();
  let saves = 0;
  const repository = {
    getExecution: async id => records.get(id),
    saveExecution: saveExecution ?? (async execution => { saves += 1; records.set(execution.executionId, execution); }),
    listExecutionPage: async () => ({ items: [...records.values()], nextCursor: undefined }),
    listExecutionIssueDetails: async id => records.get(id)?.issueDetails ?? [],
  };
  const rules = { getRule: async id => id === RULE_ID ? { ruleId: id, name: 'OIC archival rule', projectIds: ['10001'], jql: 'project = OIC' } : undefined };
  return { records, get saves() { return saves; }, service: createExecutionService({ authorize: authorize ?? (async () => globalAccess), rules, repository }) };
}

const payload = overrides => ({
  executionId: EXECUTION_ID,
  ruleId: RULE_ID,
  status: 'Running',
  startedAt: STARTED,
  issuesProcessed: 0,
  attachmentsDownloaded: 0,
  errors: 0,
  ...overrides,
});

test('records a running execution and updates it to succeeded', async () => {
  const { service, records } = harness();
  await service.recordExecution(payload());
  const completed = await service.recordExecution(payload({
    status: 'Succeeded', endedAt: ENDED, issuesFound: 23, issuesProcessed: 21,
    issuesArchived: 21, issuesSkipped: 2, issuesFailed: 0, attachmentsDownloaded: 15,
    runDirectory: '/var/lib/aca/work/run', packageLocation: '/mnt/share/archive/run',
    issueDetails: [{ issueKey: 'OIC-1676', updatedAt: '2026-09-23T12:00:00.000Z', specialId: 'SPECIAL-1', directory: '/mnt/share/archive/run/OIC-1676', status: 'Archived' }],
  }));
  assert.equal(records.size, 1);
  assert.equal(completed.status, 'Succeeded');
  assert.equal(completed.durationSeconds, 7.5);
  assert.equal(completed.processed, 21);
  assert.equal(completed.found, 23);
  assert.equal(completed.archived, 21);
  assert.equal(completed.skipped, 2);
  assert.equal(completed.failed, 0);
  assert.equal(completed.exported, 15);
  assert.equal(completed.packageLocation, '/mnt/share/archive/run');
  assert.equal(completed.ruleName, 'OIC archival rule');
  assert.deepEqual(completed.projectIds, ['10001']);
  assert.equal(completed.issueDetailCount, 1);
  assert.deepEqual((await service.listExecutionIssueDetails({ executionId: EXECUTION_ID }, {})).items, [{
    issueKey: 'OIC-1676', updatedAt: '2026-09-23T12:00:00.000Z', specialId: 'SPECIAL-1',
    directory: '/mnt/share/archive/run/OIC-1676', status: 'Archived',
  }]);
});

test('records a failed execution with error details', async () => {
  const { service } = harness();
  const failed = await service.recordExecution(payload({
    status: 'Failed', endedAt: ENDED, issuesFound: 5, issuesProcessed: 4,
    issuesArchived: 3, issuesFailed: 2, errors: 2, error: 'Two attachments failed',
    errorDetails: ['OIC-1 attachment 10 failed', 'OIC-2 attachment 11 failed'],
  }));
  assert.equal(failed.status, 'Failed');
  assert.equal(failed.errors, 2);
  assert.equal(failed.error, 'Two attachments failed');
  assert.equal(failed.failed, 2);
  assert.deepEqual(failed.errorDetails, ['OIC-1 attachment 10 failed', 'OIC-2 attachment 11 failed']);
});

test('rejects invalid counters, timestamps, statuses, and unknown rules', async () => {
  const { service } = harness();
  await assert.rejects(service.recordExecution(payload({ issuesProcessed: -1 })), /non-negative/);
  await assert.rejects(service.recordExecution(payload({ issuesFound: 1, issuesProcessed: 2 })), /cannot exceed/);
  await assert.rejects(service.recordExecution(payload({ errorDetails: Array(21).fill('failure') })), /invalid/);
  await assert.rejects(service.recordExecution(payload({ issueDetails: [{ issueKey: 'OIC-1', status: 'Unknown' }] })), /status/);
  await assert.rejects(service.recordExecution(payload({ status: 'Unknown' })), /status/);
  await assert.rejects(service.recordExecution(payload({ status: 'Succeeded', endedAt: 'invalid' })), /timestamp/);
  await assert.rejects(service.recordExecution(payload({ ruleId: '22222222-2222-4222-8222-222222222222' })), /does not exist/);
});

test('prevents execution identity and terminal status changes', async () => {
  const { service } = harness();
  await service.recordExecution(payload({ status: 'Succeeded', endedAt: ENDED }));
  await assert.rejects(service.recordExecution(payload({ status: 'Failed', endedAt: ENDED, errors: 1 })), /completed execution/);
  await assert.rejects(service.recordExecution(payload({ startedAt: '2026-09-23T13:24:00.000Z' })), /start time/);
});

test('treats identical retries as idempotent without rewriting KVS', async () => {
  const testHarness = harness();
  await testHarness.service.recordExecution(payload());
  await testHarness.service.recordExecution(payload());
  assert.equal(testHarness.saves, 1);

  const completedPayload = payload({ status: 'Succeeded', endedAt: ENDED, issuesProcessed: 2 });
  await testHarness.service.recordExecution(completedPayload);
  await testHarness.service.recordExecution(completedPayload);
  assert.equal(testHarness.saves, 2);
});

test('rejects late and conflicting updates after completion', async () => {
  const { service, records } = harness();
  await service.recordExecution(payload());
  await service.recordExecution(payload({ status: 'Succeeded', endedAt: ENDED, issuesProcessed: 2 }));
  await assert.rejects(service.recordExecution(payload()), /completed execution cannot be updated/);
  await assert.rejects(
    service.recordExecution(payload({ status: 'Succeeded', endedAt: ENDED, issuesProcessed: 3 })),
    /completed execution cannot be updated/,
  );
  assert.equal(records.get(EXECUTION_ID).issuesProcessed, 2);
});

test('rejects conflicting duplicate Running submissions', async () => {
  const { service } = harness();
  await service.recordExecution(payload());
  await assert.rejects(service.recordExecution(payload({ issuesProcessed: 1 })), /conflicting duplicate/);
});

test('lists execution DTOs only for authorized administrators', async () => {
  let authorized = false;
  const { service, records } = harness({ authorize: async () => { authorized = true; return globalAccess; } });
  await service.recordExecution(payload());
  const page = await service.listExecutions({}, {});
  assert.equal(authorized, true);
  assert.equal(page.items[0].id, EXECUTION_ID);

  const denied = harness({ authorize: async () => { throw new Error('administrator required'); } }).service;
  await assert.rejects(denied.listExecutions({}, {}), /administrator/);
  assert.equal(records.size, 1);
});

test('filters execution summaries by all associated projects', async () => {
  const access = {
    accountId: 'project-admin', isGlobalAdmin: false, isSiteAdmin: false,
    administeredProjectIds: new Set(['10002']),
  };
  const { service } = harness({ authorize: async () => access });
  await service.recordExecution(payload());
  assert.deepEqual((await service.listExecutions({}, {})).items, []);
});

test('does not report success when execution persistence fails', async () => {
  const { service } = harness({ saveExecution: async () => { throw new Error('KVS unavailable'); } });
  await assert.rejects(service.recordExecution(payload()), /KVS unavailable/);
});
