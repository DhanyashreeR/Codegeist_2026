import assert from 'node:assert/strict';
import test from 'node:test';
import { createConfigurationAudit } from '../src/backend/configuration/configuration-audit.js';

test('configuration audit records only changed business settings', () => {
  const previous = { fileSharePath: '/mnt/old', adminGroups: ['old'], revision: 1, updatedAt: 'old' };
  const next = { fileSharePath: '/mnt/new', adminGroups: ['one', 'two'], revision: 2, updatedAt: 'new' };
  const audit = createConfigurationAudit(previous, next, 'admin', '2026-11-04T12:00:00.000Z', 'event-1');
  assert.deepEqual(audit.changes, [
    { field: 'fileSharePath', previous: '/mnt/old', next: '/mnt/new' },
    { field: 'adminGroups', previous: 'old', next: 'one, two' },
  ]);
  assert.equal(audit.changedFields.includes('revision'), false);
  assert.equal(audit.changedFields.includes('updatedAt'), false);
});
