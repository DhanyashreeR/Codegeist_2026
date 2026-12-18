import assert from 'node:assert/strict';
import test from 'node:test';
import { PAGE_ROUTES, pageFromPathname } from '../src/frontend/app/routes.js';

test('defines a distinct Forge route for every ACA page', () => {
  assert.deepEqual(PAGE_ROUTES, {
    assets: '/assets',
    overview: '/overview',
  attachments: '/attachments',
  favorites: '/favorites',
  rules: '/my-rules',
    explorer: '/explorer',
    process: '/process-log',
    audit: '/audit-log',
    configuration: '/configuration',
  });
  assert.equal(new Set(Object.values(PAGE_ROUTES)).size, 9);
});

test('maps Jira sidebar routes to ACA pages', () => {
  assert.equal(pageFromPathname('/my-rules'), 'rules');
  assert.equal(pageFromPathname('/process-log'), 'process');
  assert.equal(pageFromPathname('/audit-log/'), 'audit');
  assert.equal(pageFromPathname('configuration'), 'configuration');
});

test('uses Overview for the app root and unknown routes', () => {
  assert.equal(pageFromPathname('/'), 'overview');
  assert.equal(pageFromPathname(undefined), 'overview');
  assert.equal(pageFromPathname('/not-a-page'), 'overview');
});

