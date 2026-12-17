import assert from 'node:assert/strict';
import test from 'node:test';
import { createRulesWebtrigger } from '../src/backend/webtriggers/rules.js';

const request = token => ({ headers: token ? { Authorization: [`Bearer ${token}`] } : {} });
const silentLogger = { error() {} };

test('returns all KVS rule pages in the existing public rule model', async () => {
  const pages = [
    { items: [{ ruleId: 'b', name: 'Disabled', enabled: false, destinationId: 'ACA_ARCHIVE', relativeSubfolder: '/mnt/example-share/B' }], nextCursor: 'next' },
    { items: [{ ruleId: 'a', name: 'Enabled', enabled: true, exportPath: '/mnt/example-share/A' }], nextCursor: undefined },
  ];
  const cursors = [];
  const handler = createRulesWebtrigger({
    configuredSecret: 'test-secret',
    listPage: async cursor => { cursors.push(cursor); return pages.shift(); },
    getConfiguration: async () => ({ fileSharePath: '/mnt/example-share/DEMO', allowedJiraBaseUrl: 'https://jira.example.com' }),
    logger: silentLogger,
  });

  const response = await handler(request('test-secret'));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(cursors, [undefined, 'next']);
  assert.deepEqual(JSON.parse(response.body), {
    rules: [
      { id: 'a', name: 'Enabled', enabled: true, destinationId: 'ACA_ARCHIVE', exportPath: '/mnt/example-share/A' },
      { id: 'b', name: 'Disabled', enabled: false, destinationId: 'ACA_ARCHIVE', exportPath: '/mnt/example-share/B' },
    ],
    configuration: {
      allowedJiraBaseUrl: 'https://jira.example.com',
      technicalUser: '',
      errorMailRecipients: [],
      robustnessRuleIds: [],
      manualRuleExecutionEnabled: false,
      dryRunExecutionEnabled: false,
    },
  });
});

test('returns 401 when the bearer credential is missing', async () => {
  const handler = createRulesWebtrigger({ configuredSecret: 'test-secret', logger: silentLogger });
  assert.equal((await handler(request())).statusCode, 401);
});

test('returns 403 when the bearer credential is incorrect', async () => {
  const handler = createRulesWebtrigger({ configuredSecret: 'test-secret', logger: silentLogger });
  assert.equal((await handler(request('wrong-secret'))).statusCode, 403);
});

test('fails closed when the Forge secret is not configured', async () => {
  const handler = createRulesWebtrigger({ configuredSecret: '', logger: silentLogger });
  assert.equal((await handler(request('anything'))).statusCode, 500);
});

test('returns 500 without exposing storage error details', async () => {
  const handler = createRulesWebtrigger({
    configuredSecret: 'test-secret',
    listPage: async () => { throw new Error('sensitive KVS detail'); },
    getConfiguration: async () => ({}),
    logger: silentLogger,
  });
  const response = await handler(request('test-secret'));
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.includes('sensitive'), false);
});

test('authenticated worker can consume the one-time full export flag', async () => {
  const calls = [];
  const handler = createRulesWebtrigger({
    configuredSecret: 'test-secret',
    consumeFullExport: async payload => {
      calls.push(payload);
      return { consumed: true, rule: { id: payload.ruleId, exportAllNextRun: false } };
    },
    logger: silentLogger,
  });
  const body = {
    action: 'consumeExportAllNextRun',
    ruleId: '11111111-1111-4111-8111-111111111111',
    expectedRevision: 4,
  };
  const response = await handler({
    method: 'POST',
    headers: { Authorization: ['Bearer test-secret'] },
    body: JSON.stringify(body),
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(calls, [body]);
  assert.equal(JSON.parse(response.body).consumed, true);
});

test('worker rule updates reject unsupported actions', async () => {
  const handler = createRulesWebtrigger({ configuredSecret: 'test-secret', logger: silentLogger });
  const response = await handler({
    method: 'POST',
    headers: { Authorization: ['Bearer test-secret'] },
    body: JSON.stringify({ action: 'deleteEverything' }),
  });
  assert.equal(response.statusCode, 400);
});
