import api, { route } from '@forge/api';

const CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_CONCURRENT_REQUESTS = 10;
const INTERNAL_ACTORS = new Set(['aca-worker']);
const displayNameCache = new Map();

async function requestJiraUser(accountId) {
  return api.asApp().requestJira(route`/rest/api/3/user?accountId=${accountId}`);
}

function cachedDisplayName(accountId, now) {
  const cached = displayNameCache.get(accountId);
  if (!cached || cached.expiresAt <= now) return undefined;
  return cached.displayName;
}

async function loadDisplayName(accountId, request, logger, now) {
  const cached = cachedDisplayName(accountId, now);
  if (cached) return [accountId, cached];

  try {
    const response = await request(accountId);
    if (!response?.ok) throw new Error(`Jira returned HTTP ${response?.status ?? 'unknown'}.`);
    const user = await response.json();
    const displayName = String(user?.displayName ?? '').trim();
    if (!displayName) throw new Error('Jira did not return a display name.');
    displayNameCache.set(accountId, { displayName, expiresAt: now + CACHE_TTL_MS });
    return [accountId, displayName];
  } catch (error) {
    logger.warn(`Archive Vault could not resolve the audit author ${accountId}; the account ID will be shown.`, error);
    return [accountId, accountId];
  }
}

/** Resolve Jira Cloud account IDs to privacy-safe Jira display names. */
export async function resolveJiraUserDisplayNames(accountIds, {
  request = requestJiraUser,
  logger = console,
  now = Date.now(),
} = {}) {
  const uniqueIds = [...new Set((accountIds ?? []).map(value => String(value ?? '').trim()).filter(Boolean))];
  const resolved = new Map();
  for (const accountId of uniqueIds.filter(value => INTERNAL_ACTORS.has(value))) resolved.set(accountId, accountId);
  const jiraAccountIds = uniqueIds.filter(value => !INTERNAL_ACTORS.has(value));
  for (let offset = 0; offset < jiraAccountIds.length; offset += MAX_CONCURRENT_REQUESTS) {
    const batch = jiraAccountIds.slice(offset, offset + MAX_CONCURRENT_REQUESTS);
    const results = await Promise.all(batch.map(accountId => loadDisplayName(accountId, request, logger, now)));
    for (const [accountId, displayName] of results) resolved.set(accountId, displayName);
  }
  return resolved;
}
