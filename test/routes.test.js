import assert from 'node:assert/strict';
import test from 'node:test';
import { PAGE_ROUTES, pageFromPathname } from '../src/frontend/app/routes.js';

test('defines a distinct Forge route for every ACA page', () => {
  assert.deepEqual(PAGE_ROUTES, {
    rules: '/my-rules',
    process: '/process-log',
    audit: '/audit-log',
    configuration: '/configuration',
  });
  assert.equal(new Set(Object.values(PAGE_ROUTES)).size, 4);
});

test('maps Jira sidebar routes to ACA pages', () => {
  assert.equal(pageFromPathname('/my-rules'), 'rules');
  assert.equal(pageFromPathname('/process-log'), 'process');
  assert.equal(pageFromPathname('/audit-log/'), 'audit');
  assert.equal(pageFromPathname('configuration'), 'configuration');
});

test('uses My Rules for the app root and unknown routes', () => {
  assert.equal(pageFromPathname('/'), 'rules');
  assert.equal(pageFromPathname(undefined), 'rules');
  assert.equal(pageFromPathname('/not-a-page'), 'rules');
});
