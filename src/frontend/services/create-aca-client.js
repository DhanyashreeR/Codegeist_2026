import { invoke, requestJira } from '@forge/bridge';
import {previewRule} from '../domain/wizard.js';
import { fetchJiraCatalog, filterCatalogForAccess } from './jira-service.js';

async function collectPages(functionKey) {
  const items = [];
  let cursor;
  let pageCount = 0;
  do {
    const page = await invoke(functionKey, cursor ? { cursor } : {});
    items.push(...page.items);
    cursor = page.nextCursor;
    pageCount += 1;
    if (pageCount > 100) throw new Error('Archiva storage returned too many pages. Narrow the requested data set.');
  } while (cursor);
  return items;
}

export function createAcaClient() {
  let catalogPromise;
  return {
    access: () => invoke('access:get'),
    // Jira catalog data remains a direct, user-scoped frontend request. Only
    // Archiva-owned rule data crosses the resolver boundary introduced in Step 2.
    catalog: access => catalogPromise ??= fetchJiraCatalog(requestJira)
      .then(catalog => filterCatalogForAccess(catalog, access))
      .catch(error => { catalogPromise = undefined; throw error; }),
    rules: () => collectPages('rules:list'),
    audit: async () => (await collectPages('audit:list')).sort((left, right) => right.at.localeCompare(left.at)),
    processes: async () => (await collectPages('executions:list')).sort((left, right) => right.startedAt.localeCompare(left.startedAt)),
    executionDetails: async executionId => {
      const response = /** @type {{ items: Array<Record<string, string>> }} */ (await invoke('executions:details', { executionId }));
      return response.items;
    },
    configuration: () => invoke('configuration:get'),
    configurationAudit: async () => (await collectPages('configuration-audit:list')).sort((left, right) => right.at.localeCompare(left.at)),
    saveConfiguration: configuration => invoke('configuration:save', { configuration, expectedRevision: configuration.revision }),
    save: (draft, id) => invoke('rules:save', {
      draft,
      id,
      expectedRevision: id ? draft.revision : undefined,
      requestId: id ? undefined : globalThis.crypto.randomUUID(),
    }),
    remove: (id, expectedRevision) => invoke('rules:delete', { id, expectedRevision }),
    setEnabled: (id, enabled, expectedRevision) => invoke('rules:set-enabled', { id, enabled, expectedRevision }),
    requestRun: (id, expectedRevision, dryRun = false) => invoke('rules:request-run', {
      id, expectedRevision, dryRun, requestId: globalThis.crypto.randomUUID(),
    }),
    checkIssues: draft => previewRule(requestJira, draft),
  };
}
