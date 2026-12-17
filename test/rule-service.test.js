import assert from 'node:assert/strict';
import test from 'node:test';
import { createRuleService } from '../src/backend/rules/rule-service.js';

const RULE_ID = '11111111-1111-4111-8111-111111111111';
const EVENT_ID = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-09-22T12:00:00.000Z';
const globalAccess = { accountId: 'admin-account', isGlobalAdmin: true, isSiteAdmin: true, administeredProjectIds: new Set() };

function validDraft(overrides = {}) {
  return {
    name: 'Completed issues', projectIds: ['10001'], frequency: 'daily', weekdays: [1], monthDay: 1,
    time: '22:00', timezone: 'Asia/Kolkata', selection: 'jql', jql: 'project = ACA', filterId: '',
    destinationId: 'ACA_ARCHIVE', exportPath: '/mnt/example-share/ACA/completed', attachmentHandling: 'export',
    exportIssueHistory: false, metadataField: '', description: 'Archive completed issues', enabled: true,
    exportAllNextRun: false, ...overrides,
  };
}

function harness({ authorize, persist, configuration = {} } = {}) {
  const records = new Map();
  const audits = [];
  let nextDisplayId = 1;
  const repository = {
    getRule: async id => records.get(id),
    listRulePage: async () => ({ items: [...records.values()].filter(rule => !rule.deletedAt), nextCursor: undefined }),
    listAuditPage: async () => ({ items: audits, nextCursor: undefined }),
    allocateRuleDisplayId: async () => nextDisplayId++,
    persistRuleChange: persist ?? (async (rule, audit) => { records.set(rule.ruleId, rule); audits.push(audit); }),
  };
  return {
    records, audits,
    service: createRuleService({
      authorize: authorize ?? (async () => globalAccess),
      validateReferences: async rule => rule,
      repository,
      newId: () => EVENT_ID,
      now: () => NOW,
      loadConfiguration: async () => configuration,
      resolveAuthorNames: async accountIds => new Map(accountIds.map(accountId => [accountId, accountId === 'admin-account' ? 'Jira Administrator' : accountId])),
    }),
  };
}

test('creates a rule and audit event only after persistence succeeds', async () => {
  const { service, records, audits } = harness();
  const result = await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  assert.equal(result.rule.id, RULE_ID);
  assert.equal(result.rule.displayId, 1);
  assert.equal(result.rule.createdBy, 'admin-account');
  assert.equal(result.rule.createdAt, NOW);
  assert.equal(result.rule.revision, 1);
  assert.equal(result.rule.destinationId, 'ACA_ARCHIVE');
  assert.equal(records.get(RULE_ID).enabled, true);
  assert.equal(audits[0].action, 'Create');
  assert.equal(audits[0].actorAccountId, 'admin-account');
});

test('manual and dry runs require configuration and persist one pending request', async () => {
  const { service } = harness({ configuration: { manualRuleExecutionEnabled: true, dryRunExecutionEnabled: true } });
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  const requested = await service.requestRuleRun({ id: RULE_ID, expectedRevision: 1, requestId: EVENT_ID, dryRun: true }, {});
  assert.equal(requested.rule.manualRunRequest.id, EVENT_ID);
  assert.equal(requested.rule.manualRunRequest.dryRun, true);
  assert.equal(requested.audit, undefined);
  await assert.rejects(
    service.requestRuleRun({ id: RULE_ID, expectedRevision: 2, requestId: '33333333-3333-4333-8333-333333333333' }, {}),
    /already pending/,
  );
});

test('manual execution is rejected when globally disabled', async () => {
  const { service } = harness();
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  await assert.rejects(
    service.requestRuleRun({ id: RULE_ID, expectedRevision: 1, requestId: EVENT_ID }, {}),
    /disabled/,
  );
});

test('updates a rule while preserving creation metadata', async () => {
  const { service, records } = harness();
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  const original = records.get(RULE_ID);
  const result = await service.saveRule({ id: RULE_ID, expectedRevision: 1, draft: validDraft({ name: 'Updated' }) }, {});
  assert.equal(result.rule.name, 'Updated');
  assert.equal(result.rule.createdAt, original.createdAt);
  assert.equal(result.rule.createdBy, original.createdBy);
  assert.equal(result.rule.displayId, original.displayId);
  assert.equal(result.rule.revision, 2);
  assert.equal(result.audit.action, 'update');
});

test('persists enabled state and returns it from rule listing', async () => {
  const { service } = harness();
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  const changed = await service.setRuleEnabled({ id: RULE_ID, enabled: false, expectedRevision: 1 }, {});
  assert.equal(changed.rule.enabled, false);
  assert.equal(changed.audit.action, 'update');
  const listed = await service.listRules({}, {});
  assert.equal(listed.items[0].enabled, false);
  assert.equal(listed.items[0].revision, 2);
});

test('does not write an audit event when enabled state is unchanged', async () => {
  const { service, audits } = harness();
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  const unchanged = await service.setRuleEnabled({ id: RULE_ID, enabled: true, expectedRevision: 1 }, {});
  assert.equal(unchanged.rule.revision, 1);
  assert.equal(unchanged.audit, undefined);
  assert.equal(audits.length, 1);
});

test('soft deletes a rule and retains a delete audit event', async () => {
  const { service, records, audits } = harness();
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  const deleted = await service.deleteRule({ id: RULE_ID, expectedRevision: 1 }, {});
  assert.equal(deleted.rule.enabled, false);
  assert.equal(records.get(RULE_ID).deletedAt, NOW);
  assert.equal(audits.at(-1).action, 'Delete');
  assert.equal((await service.listRules({}, {})).items.length, 0);
  assert.equal((await service.listAudit({}, {})).items.length, 2);
});

test('audit listing requires authorization and returns audit DTOs', async () => {
  let authorizations = 0;
  const { service, audits } = harness({ authorize: async () => { authorizations += 1; return globalAccess; } });
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  audits.push({
    ...audits[0],
    eventId: EVENT_ID,
    action: 'Manual run consumed',
  });
  const page = await service.listAudit({}, {});
  assert.equal(authorizations, 2);
  assert.equal(page.items.length, 1);
  assert.equal(page.items[0].id, RULE_ID);
  assert.equal(page.items[0].author, 'Jira Administrator');
  assert.equal(page.items[0].action, 'create');
  assert.ok(Array.isArray(page.items[0].changes));
});

test('rejects invalid input before storage is called', async () => {
  let writes = 0;
  const { service } = harness({ persist: async () => { writes += 1; } });
  await assert.rejects(service.saveRule({ draft: validDraft({ jql: '' }), requestId: RULE_ID }, {}), /JQL/);
  assert.equal(writes, 0);
});

test('rejects unauthorized access before storage is called', async () => {
  let writes = 0;
  const { service } = harness({
    authorize: async () => { throw new Error('Archive Vault access requires project-administrator permission.'); },
    persist: async () => { writes += 1; },
  });
  await assert.rejects(service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {}), /administrator/);
  assert.equal(writes, 0);
});

test('project administrators see and manage only rules for every administered project', async () => {
  const access = {
    accountId: 'project-admin', isGlobalAdmin: false, isSiteAdmin: false,
    administeredProjectIds: new Set(['10001']),
  };
  const { service, records, audits } = harness({ authorize: async () => access });
  await service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {});
  records.set('33333333-3333-4333-8333-333333333333', {
    ...records.get(RULE_ID),
    ruleId: '33333333-3333-4333-8333-333333333333',
    projectIds: ['10001', '10002'],
  });
  audits.push({
    eventId: EVENT_ID, ruleId: '33333333-3333-4333-8333-333333333333',
    ruleName: 'Other project', projectIds: ['10001', '10002'], action: 'Edit',
    actorAccountId: 'other', occurredAt: NOW, changes: [],
  });
  assert.deepEqual((await service.listRules({}, {})).items.map(rule => rule.id), [RULE_ID]);
  assert.equal((await service.listAudit({}, {})).items.length, 1);
  await assert.rejects(
    service.setRuleEnabled({ id: '33333333-3333-4333-8333-333333333333', enabled: false, expectedRevision: 1 }, {}),
    /not authorized/,
  );
  await assert.rejects(
    service.saveRule({ draft: validDraft({ projectIds: ['10001', '10002'] }), requestId: EVENT_ID }, {}),
    /not authorized/,
  );
});

test('does not return success when KVS persistence fails', async () => {
  const { service } = harness({ persist: async () => { throw new Error('KVS unavailable'); } });
  await assert.rejects(service.saveRule({ draft: validDraft(), requestId: RULE_ID }, {}), /KVS unavailable/);
});
