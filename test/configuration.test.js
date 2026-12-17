import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeConfiguration, validateConfiguration } from '../src/shared/domain/configuration.js';
import { createConfigurationService } from '../src/backend/configuration/configuration-service.js';

test('normalizes comma-separated administrator configuration', () => {
  const configuration = normalizeConfiguration({
    fileSharePath: '/mnt/example-share/DEMO',
    technicalUser: 'technical-service-account@example.com',
    errorMailRecipients: 'first@example.com, second@example.com',
    adminGroups: 'jira-administrators; aca-admins',
    recentExecutionCount: '7',
  });
  assert.deepEqual(configuration.errorMailRecipients, ['first@example.com', 'second@example.com']);
  assert.deepEqual(configuration.adminGroups, ['jira-administrators', 'aca-admins']);
  assert.equal(configuration.recentExecutionCount, 7);
  assert.deepEqual(validateConfiguration(configuration), {});
});

test('migrates the former single robustness rule setting to a list', () => {
  const configuration = normalizeConfiguration({ robustnessRuleId: '11111111-1111-4111-8111-111111111111' });
  assert.deepEqual(configuration.robustnessRuleIds, ['11111111-1111-4111-8111-111111111111']);
  assert.equal('robustnessRuleId' in configuration, false);
});

test('accepts a printable reference path and rejects control characters, invalid URLs, and invalid execution limits', () => {
  const reference = normalizeConfiguration({ fileSharePath: 'Reference only', technicalUser: 'service@example.com' });
  assert.ok(validateConfiguration(reference).fileSharePath);
  for (const fileSharePath of ['C:/Archive Test','//server/share','https://example.atlassian.net/wiki/spaces/OPS']) {
    assert.equal(validateConfiguration({...reference, fileSharePath}).fileSharePath, undefined);
  }
  const errors = validateConfiguration(normalizeConfiguration({
    fileSharePath: 'invalid\u0001reference',
    technicalUser: 'not-an-email',
    recentExecutionCount: 99,
    allowedJiraBaseUrl: 'http://jira.example.com',
  }));
  assert.ok(errors.fileSharePath);
  assert.ok(errors.technicalUser);
  assert.ok(errors.recentExecutionCount);
  assert.ok(errors.allowedJiraBaseUrl);
});

test('configuration service requires authorization and persists a revisioned record', async () => {
  let stored;
  const repository = {
    getConfiguration: async () => stored,
    saveConfiguration: async value => { stored = value; },
  };
  const service = createConfigurationService({ authorize: async () => ({ accountId: 'admin-1' }), repository, now: () => '2026-10-30T10:00:00.000Z' });
  const initial = await service.getConfiguration({}, {});
  assert.equal(initial.revision, 0);
  const saved = await service.saveConfiguration({ configuration: { ...initial, fileSharePath: '/mnt/example-share/DEMO', technicalUser: 'technical-service-account@example.com', recentExecutionCount: 8 }, expectedRevision: 0 }, {});
  assert.equal(saved.revision, 1);
  assert.equal(saved.recentExecutionCount, 8);
  assert.equal(saved.updatedBy, 'admin-1');
  await assert.rejects(service.saveConfiguration({ configuration: saved, expectedRevision: 0 }, {}), /changed after/);
});

test('configuration service validates every selected robustness rule', async () => {
  let stored;
  const repository = {
    getConfiguration: async () => stored,
    saveConfiguration: async value => { stored = value; },
  };
  const selected = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
  const loaded = [];
  const service = createConfigurationService({
    authorize: async () => ({ accountId: 'admin-1' }),
    repository,
    loadRule: async id => { loaded.push(id); return id === selected[0] ? { ruleId: id } : undefined; },
  });
  await assert.rejects(service.saveConfiguration({
    configuration: {
      fileSharePath: '/mnt/share/ACA',
      technicalUser: 'service@example.com',
      robustnessRuleIds: selected,
    },
    expectedRevision: 0,
  }, {}), /does not exist/);
  assert.deepEqual(loaded, selected);
});

test('configuration service atomically records changed settings and lists their audit history', async () => {
  let stored = {
    ...normalizeConfiguration({ fileSharePath: '/mnt/share/OLD', technicalUser: 'service@example.com' }),
    revision: 1,
  };
  const audits = [];
  const repository = {
    getConfiguration: async () => stored,
    persistConfigurationChange: async (configuration, audit) => { stored = configuration; audits.push(audit); },
    saveConfiguration: async configuration => { stored = configuration; },
    listConfigurationAuditPage: async () => ({ items: audits, nextCursor: undefined }),
  };
  const service = createConfigurationService({
    authorize: async () => ({ accountId: 'admin-1' }),
    repository,
    now: () => '2026-11-04T12:00:00.000Z',
    newId: () => 'audit-1',
  });
  const saved = await service.saveConfiguration({
    configuration: { ...stored, fileSharePath: '/mnt/share/NEW', recentExecutionCount: 9 },
    expectedRevision: 1,
  }, {});
  assert.equal(audits.length, 1);
  assert.deepEqual(audits[0].changes, [
    { field: 'fileSharePath', previous: '/mnt/share/OLD', next: '/mnt/share/NEW' },
    { field: 'recentExecutionCount', previous: '5', next: '9' },
  ]);
  assert.equal(saved.audit.id, 'audit-1');
  const page = await service.listConfigurationAudit({}, {});
  assert.deepEqual(page.items[0], {
    id: 'audit-1',
    at: '2026-11-04T12:00:00.000Z',
    author: 'admin-1',
    changes: audits[0].changes,
  });
});

test('saving unchanged configuration does not create a configuration audit event', async () => {
  const stored = {
    ...normalizeConfiguration({ fileSharePath: '/mnt/share/ACA', technicalUser: 'service@example.com' }),
    revision: 2,
  };
  let persistedAudit = false;
  let saved = false;
  const service = createConfigurationService({
    authorize: async () => ({ accountId: 'admin-1' }),
    repository: {
      getConfiguration: async () => stored,
      persistConfigurationChange: async () => { persistedAudit = true; },
      saveConfiguration: async () => { saved = true; },
    },
  });
  const result = await service.saveConfiguration({ configuration: stored, expectedRevision: 2 }, {});
  assert.equal(persistedAudit, false);
  assert.equal(saved, true);
  assert.equal(result.audit, undefined);
});
