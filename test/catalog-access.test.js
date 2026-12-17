import assert from 'node:assert/strict';
import test from 'node:test';
import { filterCatalogForAccess } from '../src/frontend/services/jira-service.js';

const catalog = {
  projects: [
    { id: '10001', key: 'ONE', name: 'One' },
    { id: '10002', key: 'TWO', name: 'Two' },
  ],
  filters: [{ id: '1', name: 'Mine', jql: 'project = ONE' }],
  metadataFields: [{ id: 'customfield_1', name: 'Special ID' }],
};

test('global ACA administrators retain the full Jira project catalog', () => {
  assert.equal(filterCatalogForAccess(catalog, { isGlobalAdmin: true }), catalog);
});

test('project administrators receive only administered projects', () => {
  const filtered = filterCatalogForAccess(catalog, {
    isGlobalAdmin: false,
    administeredProjectIds: ['10002'],
  });
  assert.deepEqual(filtered.projects.map(project => project.id), ['10002']);
  assert.deepEqual(filtered.filters, catalog.filters);
  assert.deepEqual(filtered.metadataFields, catalog.metadataFields);
});
