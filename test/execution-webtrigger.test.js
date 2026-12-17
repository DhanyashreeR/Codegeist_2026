import assert from 'node:assert/strict';
import test from 'node:test';
import { createExecutionWebtrigger } from '../src/backend/webtriggers/executions.js';

const body = JSON.stringify({ executionId: 'id', status: 'Running' });
const request = (token, overrides = {}) => ({ method: 'POST', headers: token ? { Authorization: [`Bearer ${token}`] } : {}, body, ...overrides });
const silentLogger = { error() {} };

test('authenticates and records an execution payload', async () => {
  let received;
  const handler = createExecutionWebtrigger({
    configuredSecret: 'secret',
    record: async payload => { received = payload; return { id: 'id', status: 'Running' }; },
    logger: silentLogger,
  });
  const response = await handler(request('secret'));
  assert.equal(response.statusCode, 200);
  assert.deepEqual(received, { executionId: 'id', status: 'Running' });
  assert.deepEqual(JSON.parse(response.body), { execution: { id: 'id', status: 'Running' } });
});

test('rejects missing or incorrect authentication', async () => {
  const handler = createExecutionWebtrigger({ configuredSecret: 'secret', logger: silentLogger });
  assert.equal((await handler(request())).statusCode, 401);
  assert.equal((await handler(request('wrong'))).statusCode, 403);
});

test('rejects unsupported methods and invalid JSON', async () => {
  const handler = createExecutionWebtrigger({ configuredSecret: 'secret', logger: silentLogger });
  assert.equal((await handler(request('secret', { method: 'GET' }))).statusCode, 405);
  assert.equal((await handler(request('secret', { body: '{bad' }))).statusCode, 400);
});

test('returns validation errors but hides unexpected storage failures', async () => {
  const invalid = createExecutionWebtrigger({
    configuredSecret: 'secret', record: async () => { throw new Error('Execution status must be valid.'); }, logger: silentLogger,
  });
  assert.equal((await invalid(request('secret'))).statusCode, 400);

  const failed = createExecutionWebtrigger({
    configuredSecret: 'secret', record: async () => { throw new Error('sensitive KVS failure'); }, logger: silentLogger,
  });
  const response = await failed(request('secret'));
  assert.equal(response.statusCode, 500);
  assert.equal(response.body.includes('sensitive'), false);
});
