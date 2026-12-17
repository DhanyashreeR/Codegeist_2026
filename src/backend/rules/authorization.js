import api, { route } from '@forge/api';
import { normalizeConfiguration } from '../../shared/domain/configuration.js';
import { getConfiguration } from '../configuration/configuration-repository.js';

const ADMINISTER_PROJECTS = 'ADMINISTER_PROJECTS';
const ADMINISTER_JIRA = 'ADMINISTER';

function requireSignedInActor(context) {
  if (!context?.accountId || context.accountType === 'anonymous') {
    throw new Error('You must be signed in to access Archive Vault.');
  }
  return context.accountId;
}

async function requestAdministeredProjects(actor = undefined) {
  return api.asUser(actor).requestJira(route`/rest/api/3/permissions/project`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ permissions: [ADMINISTER_PROJECTS] }),
  });
}

async function requestCurrentUserGroups(accountId) {
  // Group membership is read as the app because ordinary project admins do
  // not necessarily have Jira's Browse users and groups global permission.
  return api.asApp().requestJira(route`/rest/api/3/user/groups?accountId=${accountId}`);
}

async function requestSiteAdminGroups(startAt) {
  return api.asApp().requestJira(route`/rest/api/3/group/bulk?accessType=site-admin&startAt=${startAt}&maxResults=100`);
}

async function requestCurrentUserAdminPermission(actor = undefined) {
  return api.asUser(actor).requestJira(route`/rest/api/3/mypermissions?permissions=${ADMINISTER_JIRA}`);
}

async function jsonResponse(response, message) {
  if (!response?.ok) throw new Error(message);
  return response.json();
}

function normalizedGroupNames(groups) {
  return new Set((Array.isArray(groups) ? groups : [])
    .map(group => String(group?.name ?? group).trim().toLowerCase())
    .filter(Boolean));
}

function groupIds(groups) {
  return new Set((Array.isArray(groups) ? groups : [])
    .map(group => String(group?.groupId ?? '').trim())
    .filter(Boolean));
}

async function loadSiteAdminGroupIds(request) {
  const ids = new Set();
  let startAt = 0;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    const page = await jsonResponse(
      await request(startAt),
      'Archive Vault could not verify Jira Site Admin groups.',
    );
    const values = Array.isArray(page?.values) ? page.values : [];
    for (const id of groupIds(values)) ids.add(id);
    const next = Number(page?.startAt ?? startAt) + values.length;
    if (page?.isLast === true || (Number.isFinite(page?.total) && next >= page.total) || !values.length) return ids;
    if (next <= startAt) throw new Error('Jira Site Admin group pagination did not advance.');
    startAt = next;
  }
  throw new Error('Jira returned too many Site Admin group pages.');
}

/**
 * @typedef {Object} AcaAccess
 * @property {string} accountId
 * @property {boolean} isGlobalAdmin
 * @property {boolean} isSiteAdmin
 * @property {boolean} canConfigure
 * @property {Set<string>} administeredProjectIds
 * @property {number} recentExecutionCount
 * @property {boolean} manualRuleExecutionEnabled
 * @property {boolean} dryRunExecutionEnabled
 */

/** Resolve the current user's Archive Vault role from authoritative Jira data. */
export function createAccessService({
  loadConfiguration = getConfiguration,
  projectsRequest = requestAdministeredProjects,
  groupsRequest = requestCurrentUserGroups,
  siteAdminGroupsRequest = requestSiteAdminGroups,
  adminPermissionRequest = requestCurrentUserAdminPermission,
  logger = console,
} = {}) {
  async function resolveAccess(context) {
    const accountId = requireSignedInActor(context);
    const configuration = normalizeConfiguration(await loadConfiguration() ?? {});
    let configuredGroupMember = false;
    let isSiteAdmin = false;
    let isJiraAdmin = false;
    try {
      const groups = await jsonResponse(
        await groupsRequest(accountId),
        'Archive Vault could not verify the current user’s Jira groups.',
      );
      if (configuration.adminGroups.length) {
        const memberships = normalizedGroupNames(groups);
        configuredGroupMember = configuration.adminGroups
          .some(group => memberships.has(group.toLowerCase()));
      }
      const siteAdminGroupIds = await loadSiteAdminGroupIds(siteAdminGroupsRequest);
      const membershipsById = groupIds(groups);
      isSiteAdmin = [...siteAdminGroupIds].some(groupId => membershipsById.has(groupId));
    } catch (error) {
      // Fail closed for global and Site Admin paths. The user may still qualify
      // as a project administrator through Jira's permission API below.
      logger.warn('Archive Vault administrator-group verification failed.', error);
    }

    try {
      const permissions = await jsonResponse(
        await adminPermissionRequest(context.offline ? accountId : undefined),
        'Archive Vault could not verify Jira administrator permission.',
      );
      isJiraAdmin = permissions?.permissions?.[ADMINISTER_JIRA]?.havePermission === true;
    } catch (error) {
      // Centralized Atlassian administration does not always expose Site Admin
      // through Jira's site-admin groups. ADMINISTER is the authoritative Jira
      // permission fallback and still excludes ordinary project administrators.
      logger.warn('Archive Vault Jira administrator-permission verification failed.', error);
    }

    const isGlobalAdmin = configuredGroupMember || (!configuration.adminGroups.length && isSiteAdmin);
    const canConfigure = isSiteAdmin || isJiraAdmin;
    const administeredProjectIds = new Set();
    if (!isGlobalAdmin) {
      const permitted = await jsonResponse(
        await projectsRequest(context.offline ? accountId : undefined),
        'Archive Vault could not verify your Jira project permissions. Try again.',
      );
      for (const project of Array.isArray(permitted?.projects) ? permitted.projects : []) {
        if (project?.id !== undefined) administeredProjectIds.add(String(project.id));
      }
    }

    return {
      accountId,
      isGlobalAdmin,
      isSiteAdmin,
      canConfigure,
      administeredProjectIds,
      recentExecutionCount: configuration.recentExecutionCount,
      manualRuleExecutionEnabled: configuration.manualRuleExecutionEnabled,
      dryRunExecutionEnabled: configuration.dryRunExecutionEnabled,
    };
  }

  async function requireAcaAccess(context) {
    const access = await resolveAccess(context);
    if (!access.isGlobalAdmin && !access.administeredProjectIds.size) {
      throw new Error('Archive Vault access requires configured administrator-group membership or Jira project-administrator permission.');
    }
    return access;
  }

  async function requireSiteAdmin(context) {
    const access = await resolveAccess(context);
    if (!access.canConfigure) throw new Error('Jira Site Admin or Jira Administrator permission is required for Archive Vault Configuration.');
    return access;
  }

  return { resolveAccess, requireAcaAccess, requireSiteAdmin };
}

const accessService = createAccessService();
export const resolveAcaAccess = accessService.resolveAccess;
export const requireAcaAccess = accessService.requireAcaAccess;
export const requireSiteAdmin = accessService.requireSiteAdmin;

/** @param {AcaAccess} access @param {string[]} projectIds */
export function canAccessProjectIds(access, projectIds) {
  return access.isGlobalAdmin || (
    Array.isArray(projectIds)
    && projectIds.length > 0
    && projectIds.every(projectId => access.administeredProjectIds.has(String(projectId)))
  );
}

/** @param {AcaAccess} access @param {{ projectIds?: string[] }} record */
export function canAccessRecord(access, record) {
  return canAccessProjectIds(access, record?.projectIds ?? []);
}

/** Reject direct resolver calls without revealing whether a rule exists. */
export function requireRecordAccess(access, record) {
  if (!record || !canAccessRecord(access, record)) {
    throw new Error('The requested Archive Vault record does not exist or you are not authorized to access it.');
  }
  return record;
}

export async function getAccessSummary(_payload, context) {
  const access = await requireAcaAccess(context);
  return {
    isGlobalAdmin: access.isGlobalAdmin,
    canConfigure: access.canConfigure,
    administeredProjectIds: [...access.administeredProjectIds],
    recentExecutionCount: access.recentExecutionCount,
    manualRuleExecutionEnabled: access.manualRuleExecutionEnabled,
    dryRunExecutionEnabled: access.dryRunExecutionEnabled,
  };
}
