import assert from 'node:assert/strict';
import test from 'node:test';
import { describeIssueSelection, describeSchedule, formatScheduleTime, normalizeRule, supportedTimezones, validateRule } from '../src/shared/domain/rules.js';

function validDraft() {
  return {
    name: 'Archive completed issues',
    projectIds: ['10001'],
    frequency: 'daily',
    weekdays: [1],
    monthDay: 1,
    time: '22:00',
    timezone: 'Asia/Kolkata',
    selection: 'jql',
    jql: 'project = ACA AND status = Done',
    destinationId: 'ACA_ARCHIVE',
    exportPath: '/mnt/example-share/ACA',
    attachmentHandling: 'export',
    description: 'Daily archive',
    enabled: true,
  };
}

test('normalization keeps only allow-listed rule fields', () => {
  const rule = normalizeRule({ ...validDraft(), createdBy: 'forged', revision: 999, secret: 'token' });
  assert.equal(rule.createdBy, undefined);
  assert.equal(rule.revision, undefined);
  assert.equal(rule.secret, undefined);
  assert.deepEqual(validateRule(rule), {});
});

test('unapproved and unsafe archive destinations are rejected', () => {
  const unapproved = normalizeRule({ ...validDraft(), destinationId: 'OTHER_SHARE' });
  assert.ok(validateRule(unapproved).destinationId);
  const traversal = normalizeRule({ ...validDraft(), exportPath: '/mnt/example-share/../outside' });
  assert.ok(validateRule(traversal).exportPath);
  const relative = normalizeRule({ ...validDraft(), exportPath: 'ACA' });
  assert.ok(validateRule(relative).exportPath);
});

test('invalid schedule and selection values are rejected', () => {
  const rule = normalizeRule({ ...validDraft(), frequency: 'hourly', time: '29:70', timezone: 'Not/AZone', jql: '' });
  const errors = validateRule(rule);
  assert.ok(errors.frequency);
  assert.ok(errors.time);
  assert.ok(errors.timezone);
  assert.ok(errors.jql);
});

test('only Germany and India timezones are supported', () => {
  assert.deepEqual(supportedTimezones, ['Europe/Berlin', 'Asia/Kolkata']);
  assert.deepEqual(validateRule(normalizeRule({ ...validDraft(), timezone: 'Europe/Berlin' })), {});
  assert.deepEqual(validateRule(normalizeRule({ ...validDraft(), timezone: 'Asia/Kolkata' })), {});
  assert.ok(validateRule(normalizeRule({ ...validDraft(), timezone: 'UTC' })).timezone);
  assert.ok(validateRule(normalizeRule({ ...validDraft(), timezone: 'America/New_York' })).timezone);
});

test('schedule times are displayed with AM and PM', () => {
  assert.equal(formatScheduleTime('00:00'), '12:00 AM');
  assert.equal(formatScheduleTime('10:20'), '10:20 AM');
  assert.equal(formatScheduleTime('12:00'), '12:00 PM');
  assert.equal(formatScheduleTime('16:07'), '4:07 PM');
  assert.equal(describeSchedule({ ...validDraft(), time: '16:07' }), 'Daily at 4:07 PM · Asia/Kolkata');
});

test('saved filter rules show a compact filter reference instead of full JQL', () => {
  const filterRule = { ...validDraft(), selection: 'filter', filterId: '13406', jql: 'a very long migrated query' };
  const filters = [{ id: '13406', name: 'DOR Master Query for Archival', jql: 'a very long migrated query' }];
  assert.equal(describeIssueSelection(filterRule, filters), 'Filter: DOR Master Query for Archival (13406)');
  assert.equal(describeIssueSelection(filterRule, []), 'Filter ID: 13406');
  assert.equal(describeIssueSelection(validDraft(), filters), 'JQL: project = ACA AND status = Done');
});

test('portable destinations survive normalization and validation', () => {
  for (const exportPath of ['C:\\Users\\Example\\Archive Test','D:/OneDrive - Team/Reports','\\\\nas\\share\\','//nas/share','/mnt/other/project','https://tenant.sharepoint.com/sites/Team/Shared%20Documents','https://example.atlassian.net/wiki/spaces/TEAM/pages/123','https://1drv.ms/f/s!Example']) {
    const rule = normalizeRule({...validDraft(), exportPath});
    assert.equal(rule.exportPath, exportPath);
    assert.equal(validateRule(rule).exportPath, undefined, exportPath);
  }
});
test('unsafe paths are rejected across destination types', () => {
  for (const exportPath of ['C:relative','C:\\..\\archive','\\\\host','C:\\nul','/mnt//x','/mnt/../x','https://host/%2e%2e/a','https://host/a?access_token=example','https://user:pass@host/path','http://host/path','/','file:///path']) {
    assert.ok(validateRule(normalizeRule({...validDraft(), exportPath})).exportPath, exportPath);
  }
});