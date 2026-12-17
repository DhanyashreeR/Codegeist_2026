import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canAccessProjectIds,
  createAccessService,
  requireRecordAccess,
} from '../src/backend/rules/authorization.js';

const signedIn = { accountId: 'account-123', accountType: 'atlassian' };
const response = (body, ok = true) => ({ ok, json: async () => body });

function harness({
  configuration = {}, siteAdmin = false, projects = [], groups = [],
  jiraAdmin = false, groupOk = true, siteAdminGroupsOk = true,
  adminPermissionOk = true, projectsOk = true,
} = {}) {
  const memberships = groups.map((name, index) => ({ name, groupId: `group-${index}` }));
  if (siteAdmin) memberships.push({ name: 'site-admins', groupId: 'site-admin-group' });
  return createAccessService({
    loadConfiguration: async () => configuration,
    projectsRequest: async () => response({ projects: projects.map(id => ({ id })) }, projectsOk),
    groupsRequest: async () => response(memberships, groupOk),
    siteAdminGroupsRequest: async startAt => response({
      startAt,
      total: siteAdmin ? 1 : 0,
      isLast: true,
      values: siteAdmin ? [{ name: 'site-admins', groupId: 'site-admin-group' }] : [],
    }, siteAdminGroupsOk),
    adminPermissionRequest: async () => response({
      permissions: { ADMINISTER: { havePermission: jiraAdmin } },
    }, adminPermissionOk),
    logger: { warn() {} },
  });
}

test('uses Jira Site Admin membership as the global-admin fallback when no groups are configured', async () => {
  const access = await harness({ siteAdmin: true }).requireAcaAccess(signedIn);
  assert.equal(access.accountId, 'account-123');
  assert.equal(access.isGlobalAdmin, true);
  assert.equal(access.isSiteAdmin, true);
});

test('configured ACA group membership grants global access case-insensitively', async () => {
  const access = await harness({
    configuration: { adminGroups: ['ACA-Admins'] },
    groups: ['aca-admins', 'jira-users'],
  }).requireAcaAccess(signedIn);
  assert.equal(access.isGlobalAdmin, true);
  assert.equal(access.isSiteAdmin, false);
});

test('project administrators receive only their administered project IDs', async () => {
  const access = await harness({ projects: ['10001', 10002] }).requireAcaAccess(signedIn);
  assert.equal(access.isGlobalAdmin, false);
  assert.deepEqual([...access.administeredProjectIds], ['10001', '10002']);
  assert.equal(canAccessProjectIds(access, ['10001', '10002']), true);
  assert.equal(canAccessProjectIds(access, ['10001', '10003']), false);
});

test('requires configured group, Site Admin fallback, or project-admin permission', async () => {
  await assert.rejects(harness().requireAcaAccess(signedIn), /Archive Vault access requires/);
});

test('failed group lookup fails closed but does not block valid project-admin access', async () => {
  const access = await harness({
    configuration: { adminGroups: ['aca-admins'] },
    groupOk: false,
    projects: ['10001'],
  }).requireAcaAccess(signedIn);
  assert.equal(access.isGlobalAdmin, false);
  assert.equal(access.isSiteAdmin, false);
  assert.deepEqual([...access.administeredProjectIds], ['10001']);
});

test('Configuration requires Jira Site Admin membership', async () => {
  await assert.rejects(harness({ projects: ['10001'] }).requireSiteAdmin(signedIn), /Site Admin/);
  const access = await harness({ siteAdmin: true }).requireSiteAdmin(signedIn);
  assert.equal(access.accountId, 'account-123');
});

test('Configuration accepts Jira Administrator when centralized admin is not exposed through site-admin groups', async () => {
  const access = await harness({ jiraAdmin: true }).requireSiteAdmin(signedIn);
  assert.equal(access.isSiteAdmin, false);
  assert.equal(access.canConfigure, true);
});

test('rejects anonymous callers before requesting Jira groups', async () => {
  let requested = false;
  const service = createAccessService({
    loadConfiguration: async () => ({}),
    groupsRequest: async () => { requested = true; return response([]); },
  });
  await assert.rejects(service.requireAcaAccess({ accountType: 'anonymous' }), /signed in/);
  assert.equal(requested, false);
});

test('fails closed when Jira project-permission lookup fails', async () => {
  await assert.rejects(harness({ projectsOk: false }).requireAcaAccess(signedIn), /could not verify your Jira project permissions/);
});

test('record denial does not reveal whether a rule exists', () => {
  const access = {
    accountId: 'account-123', isGlobalAdmin: false, isSiteAdmin: false,
    administeredProjectIds: new Set(['10001']), recentExecutionCount: 5,
  };
  assert.throws(() => requireRecordAccess(access, { projectIds: ['10001', '10002'] }), /does not exist or you are not authorized/);
  assert.throws(() => requireRecordAccess(access, undefined), /does not exist or you are not authorized/);
});
