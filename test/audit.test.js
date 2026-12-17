import assert from 'node:assert/strict';
import test from 'node:test';
import { auditToDto, createAuditEvent, isRuleChangeAudit } from '../src/backend/rules/audit.js';

const previous = {
  ruleId: '11111111-1111-4111-8111-111111111111',
  name: 'Old name',
  projectIds: ['10001'],
  enabled: true,
  jql: 'project = OLD',
  schemaVersion: 1,
  revision: 1,
  createdAt: '2026-09-20T10:00:00.000Z',
  createdBy: 'creator',
  updatedAt: '2026-09-20T10:00:00.000Z',
  updatedBy: 'creator',
};

const event = (action, rule, before = previous) => createAuditEvent(
  action,
  rule,
  before,
  'admin-account',
  '2026-09-22T12:00:00.000Z',
  '22222222-2222-4222-8222-222222222222',
);

test('create audit records business values and excludes generated metadata', () => {
  const audit = event('Create', previous, undefined);
  assert.deepEqual(audit.changedFields.sort(), ['enabled', 'jql', 'name', 'projectIds'].sort());
  assert.ok(audit.changes.every(change => change.previous === '—'));
  assert.equal(audit.actorAccountId, 'admin-account');
  assert.equal(audit.occurredAt, '2026-09-22T12:00:00.000Z');
});

test('edit audit includes only values that changed', () => {
  const audit = event('Edit', { ...previous, name: 'New name', jql: 'project = NEW', revision: 2 });
  assert.deepEqual(audit.changedFields, ['name', 'jql']);
  assert.deepEqual(audit.changes, [
    { field: 'name', previous: 'Old name', next: 'New name' },
    { field: 'jql', previous: 'project = OLD', next: 'project = NEW' },
  ]);
});

test('enable state audit records only the Boolean transition', () => {
  const disabled = { ...previous, enabled: false, revision: 2 };
  const audit = event('Disable', disabled);
  assert.deepEqual(audit.changes, [{ field: 'enabled', previous: 'true', next: 'false' }]);
});

test('delete audit retains previous values and exposes a safe DTO', () => {
  const deleted = { ...previous, enabled: false, deletedAt: '2026-09-22T12:00:00.000Z', revision: 2 };
  const audit = event('Delete', deleted);
  assert.ok(audit.changes.length > 0);
  assert.ok(audit.changes.every(change => change.next === '—'));
  assert.equal(audit.changes.some(change => change.field === 'deletedAt'), false);

  assert.deepEqual(auditToDto(audit, 'Jira Administrator'), {
    id: audit.eventId,
    at: audit.occurredAt,
    author: 'Jira Administrator',
    ruleId: audit.ruleId,
    ruleName: audit.ruleName,
    projectIds: audit.projectIds,
    action: 'delete',
    changes: audit.changes,
  });
});

test('uses DC-style action names and excludes execution lifecycle events', () => {
  assert.equal(auditToDto(event('Create', previous, undefined)).action, 'create');
  assert.equal(auditToDto(event('Edit', { ...previous, name: 'New name' })).action, 'update');
  assert.equal(auditToDto(event('Enable', previous)).action, 'update');
  assert.equal(auditToDto(event('Delete', previous)).action, 'delete');
  assert.equal(isRuleChangeAudit(event('Manual run requested', previous)), false);
  assert.equal(isRuleChangeAudit(event('Manual run consumed', previous)), false);
  assert.equal(isRuleChangeAudit(event('Edit', previous)), true);
});
