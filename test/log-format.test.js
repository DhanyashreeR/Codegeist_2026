import assert from 'node:assert/strict';
import test from 'node:test';
import { csvText, duration, lastExecutions, processDetails } from '../src/frontend/domain/log-format.js';

test('audit CSV escapes quotes and neutralizes spreadsheet formulas', () => {
  const csv = csvText([
    ['Author', 'Rule action'],
    ['=malicious()', 'Edit "name"'],
  ]);
  assert.equal(csv, '"Author","Rule action"\r\n"\'=malicious()","Edit ""name"""');
});

test('log formatting calculates duration and process counters', () => {
  const entry = {
    startedAt: '2026-09-22T12:00:00.000Z',
    endedAt: '2026-09-22T12:00:02.500Z',
    found: 23,
    processed: 21,
    archived: 20,
    skipped: 1,
    failed: 2,
    exported: 15,
    errors: 0,
  };
  assert.equal(duration(entry), '2.50 s');
  assert.equal(processDetails(entry), '23 found, 21 processed, 20 archived, 1 skipped, 2 failed, 15 attachments, 0 errors');
});

test('last executions returns the latest five completed runs for one rule', () => {
  const entries = [
    ...Array.from({ length: 6 }, (_, index) => ({ id: String(index), ruleId: 'a', status: 'Succeeded', startedAt: `2026-09-2${index}T12:00:00Z` })),
    { id: 'running', ruleId: 'a', status: 'Running', startedAt: '2026-10-01T12:00:00Z' },
    { id: 'other', ruleId: 'b', status: 'Failed', startedAt: '2026-10-02T12:00:00Z' },
  ];
  assert.deepEqual(lastExecutions(entries, 'a').map(entry => entry.id), ['5', '4', '3', '2', '1']);
});
