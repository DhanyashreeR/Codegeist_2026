export async function fetchJiraCatalog(request) {
  async function pages(endpoint) {
    const values = [];
    let startAt = 0;
    while (true) {
      const separator = endpoint.includes('?') ? '&' : '?';
      const response = await request(`${endpoint}${separator}startAt=${startAt}&maxResults=100`, { headers: { Accept: 'application/json' } });
      if (!response.ok) {
        const reason = response.status === 401 || response.status === 403
          ? 'Authorize the app and check Jira permissions.'
          : response.status === 429 ? 'Jira rate limit reached. Try again shortly.' : 'Try loading again.';
        throw new Error(`Unable to load Jira data (HTTP ${response.status}). ${reason}`);
      }
      const page = await response.json();
      if (!Array.isArray(page.values)) throw new Error('Jira returned an unexpected list response.');
      values.push(...page.values);
      const next = (page.startAt ?? startAt) + page.values.length;
      if (page.isLast === true || (typeof page.total === 'number' && next >= page.total) || !page.values.length) return values;
      if (next <= startAt) throw new Error('Jira pagination did not advance. Please retry.');
      startAt = next;
    }
  }
  const [projects, filters, fields] = await Promise.all([
    pages('/rest/api/3/project/search?orderBy=name'),
    pages('/rest/api/3/filter/search?expand=jql&orderBy=name'),
    pages('/rest/api/3/field/search?type=custom&orderBy=name'),
  ]);
  const customFields = fields.map(({ id, name }) => ({ id, name }));
  return {
    projects: projects.map(({ id, key, name }) => ({ id: String(id), key, name })),
    filters: filters.filter(filter => typeof filter.jql === 'string').map(({ id, name, jql }) => ({ id: String(id), name, jql })),
    metadataFields: customFields.map(({ id, name }) => ({ id, name })),
  };
}

/** Limit project choices to the projects the backend authorized for Archive Vault. */
export function filterCatalogForAccess(catalog, access) {
  if (access?.isGlobalAdmin) return catalog;
  const allowed = new Set((access?.administeredProjectIds ?? []).map(String));
  return { ...catalog, projects: catalog.projects.filter(project => allowed.has(project.id)) };
}

export async function countMatchingIssues(request, jql) {
  const response = await request('/rest/api/3/search/approximate-count', {
    method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify({ jql }),
  });
  if (!response.ok) {
    if (response.status === 400) throw new Error('Jira rejected this JQL. Review the query or saved filter.');
    throw new Error(`Unable to check matching issues (HTTP ${response.status}).`);
  }
  const result = await response.json();
  if (!Number.isFinite(result.count)) throw new Error('Jira returned an unexpected issue count.');
  return result.count;
}
