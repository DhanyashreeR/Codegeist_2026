import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveJiraUserDisplayNames } from '../src/backend/rules/user-display-names.js';

test('resolves unique Jira account IDs to display names', async () => {
  const requested = [];
  const names = await resolveJiraUserDisplayNames(['account-1', 'account-1', 'account-2'], {
    request: async accountId => {
      requested.push(accountId);
      return { ok: true, json: async () => ({ displayName: accountId === 'account-1' ? 'Pratheesh M' : 'V Padiya' }) };
    },
    now: 1,
  });

  assert.deepEqual(requested.sort(), ['account-1', 'account-2']);
  assert.equal(names.get('account-1'), 'Pratheesh M');
  assert.equal(names.get('account-2'), 'V Padiya');
});

test('falls back to the account ID when Jira cannot resolve a user', async () => {
  const warnings = [];
  const names = await resolveJiraUserDisplayNames(['deleted-account'], {
    request: async () => ({ ok: false, status: 404 }),
    logger: { warn: (...values) => warnings.push(values) },
    now: 2,
  });

  assert.equal(names.get('deleted-account'), 'deleted-account');
  assert.equal(warnings.length, 1);
});

test('keeps the ACA worker actor without requesting it from Jira', async () => {
  let requests = 0;
  const names = await resolveJiraUserDisplayNames(['aca-worker'], {
    request: async () => { requests += 1; },
  });

  assert.equal(names.get('aca-worker'), 'aca-worker');
  assert.equal(requests, 0);
});
