import api, { route } from '@forge/api';

async function jiraJson(path, options) {
  const response = await api.asUser().requestJira(path, options);
  if (!response.ok) {
    const detail = response.status === 400 ? 'Jira rejected the supplied value.' : `Jira returned HTTP ${response.status}.`;
    throw new Error(`Unable to validate the archival rule. ${detail}`);
  }
  return response.json();
}

async function loadVisibleProjectIds() {
  const ids = new Set();
  let startAt = 0;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await jiraJson(route`/rest/api/3/project/search?startAt=${startAt}&maxResults=100`);
    if (!Array.isArray(page.values)) throw new Error('Jira returned an unexpected project list.');
    page.values.forEach(project => ids.add(String(project.id)));
    const next = (page.startAt ?? startAt) + page.values.length;
    if (page.isLast === true || (Number.isFinite(page.total) && next >= page.total) || !page.values.length) return ids;
    if (next <= startAt) throw new Error('Jira project validation did not advance.');
    startAt = next;
  }
  throw new Error('Jira returned too many project pages while validating the rule.');
}

async function resolveFilterJql(filterId) {
  const filter = await jiraJson(route`/rest/api/3/filter/${filterId}?expand=jql`);
  if (typeof filter.jql !== 'string' || !filter.jql.trim()) throw new Error('The selected Jira filter does not contain valid JQL.');
  return filter.jql.trim();
}

async function validateJql(jql) {
  await jiraJson(route`/rest/api/3/search/approximate-count`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql }),
  });
}

/** Validate Jira-owned references as the authenticated administrator. */
export async function validateJiraRule(rule) {
  const visibleProjectIds = await loadVisibleProjectIds();
  const missing = rule.projectIds.filter(projectId => !visibleProjectIds.has(projectId));
  if (missing.length) throw new Error(`Unknown or inaccessible Jira project: ${missing[0]}.`);
  const resolved = rule.selection === 'filter' ? { ...rule, jql: await resolveFilterJql(rule.filterId) } : rule;
  await validateJql(resolved.jql);
  return resolved;
}
