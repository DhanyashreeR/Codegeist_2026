import { firstValidationError, normalizeRule } from '../../shared/domain/rules.js';
import { auditToDto, createAuditEvent, isRuleChangeAudit } from './audit.js';
import { canAccessRecord, requireAcaAccess, requireRecordAccess } from './authorization.js';
import { validateJiraRule } from './jira-validation.js';
import { ruleToDto } from './rule-dto.js';
import * as ruleRepository from './rule-repository.js';
import { getConfiguration } from '../configuration/configuration-repository.js';
import { normalizeConfiguration } from '../../shared/domain/configuration.js';
import { resolveJiraUserDisplayNames } from './user-display-names.js';

const defaultNewId = () => globalThis.crypto.randomUUID();
const defaultNow = () => new Date().toISOString();

function requireRuleId(value) {
  const ruleId = String(value ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ruleId)) {
    throw new Error('A valid rule ID is required.');
  }
  return ruleId;
}

function requireCurrentRule(rule, expectedRevision) {
  if (!rule || rule.deletedAt) throw new Error('This archival rule no longer exists.');
  if (!Number.isInteger(expectedRevision) || expectedRevision !== rule.revision) {
    throw new Error('This rule changed after you opened it. Reload Archive Vault and try again.');
  }
}

function requireRequestId(value) {
  return requireRuleId(value);
}

export function createRuleService({
  authorize = requireAcaAccess,
  validateReferences = validateJiraRule,
  repository = ruleRepository,
  loadConfiguration = getConfiguration,
  resolveAuthorNames = resolveJiraUserDisplayNames,
  newId = defaultNewId,
  now = defaultNow,
} = {}) {
  async function auditDto(audit) {
    const names = await resolveAuthorNames([audit.actorAccountId]);
    return auditToDto(audit, names.get(audit.actorAccountId) ?? audit.actorAccountId);
  }

  async function changeResult(rule, audit) {
    return { rule: ruleToDto(rule), audit: await auditDto(audit) };
  }

  return {
    async listRules(payload = {}, context) {
      const access = await authorize(context);
      const page = await repository.listRulePage(payload.cursor);
      return { ...page, items: page.items.filter(rule => canAccessRecord(access, rule)).map(ruleToDto) };
    },

    async listAudit(payload = {}, context) {
      const access = await authorize(context);
      const page = await repository.listAuditPage(payload.cursor);
      const visible = page.items.filter(audit => isRuleChangeAudit(audit) && canAccessRecord(access, audit));
      const names = await resolveAuthorNames(visible.map(audit => audit.actorAccountId));
      return {
        ...page,
        items: visible.map(audit => auditToDto(audit, names.get(audit.actorAccountId) ?? audit.actorAccountId)),
      };
    },

    async saveRule(payload = {}, context) {
      const access = await authorize(context);
      const actor = access.accountId;
      let settings = normalizeRule(payload.draft);
      firstValidationError(settings);
      requireRecordAccess(access, settings);

      if (!payload.id) {
        const ruleId = requireRuleId(payload.requestId);
        const existing = await repository.getRule(ruleId);
        if (existing?.deletedAt) throw new Error('This create request ID belongs to a deleted rule. Start a new rule request.');
        if (existing) {
          requireRecordAccess(access, existing);
          return { rule: ruleToDto(existing) };
        }
        settings = await validateReferences(settings);
        firstValidationError(settings);
        const timestamp = now();
        const displayId = await repository.allocateRuleDisplayId();
        const rule = {
          ...settings,
          ruleId, displayId, schemaVersion: 1, revision: 1,
          createdAt: timestamp, createdBy: actor, updatedAt: timestamp, updatedBy: actor,
        };
        const audit = createAuditEvent('Create', rule, undefined, actor, timestamp, payload.requestId);
        await repository.persistRuleChange(rule, audit);
        return await changeResult(rule, audit);
      }

      const ruleId = requireRuleId(payload.id);
      const previous = await repository.getRule(ruleId);
      requireRecordAccess(access, previous);
      requireCurrentRule(previous, payload.expectedRevision);
      settings = await validateReferences(settings);
      firstValidationError(settings);
      const timestamp = now();
      const rule = {
        ...settings,
        ruleId,
        displayId: previous.displayId,
        schemaVersion: previous.schemaVersion,
        revision: previous.revision + 1,
        createdAt: previous.createdAt,
        createdBy: previous.createdBy,
        updatedAt: timestamp,
        updatedBy: actor,
        ...(previous.manualRunRequest ? { manualRunRequest: previous.manualRunRequest } : {}),
      };
      const audit = createAuditEvent('Edit', rule, previous, actor, timestamp, newId());
      await repository.persistRuleChange(rule, audit);
      return await changeResult(rule, audit);
    },

    async setRuleEnabled(payload = {}, context) {
      const access = await authorize(context);
      const actor = access.accountId;
      const ruleId = requireRuleId(payload.id);
      const previous = await repository.getRule(ruleId);
      requireRecordAccess(access, previous);
      requireCurrentRule(previous, payload.expectedRevision);
      if (typeof payload.enabled !== 'boolean') throw new Error('Enabled must be true or false.');
      if (previous.enabled === payload.enabled) return { rule: ruleToDto(previous) };
      const timestamp = now();
      const rule = { ...previous, enabled: payload.enabled, revision: previous.revision + 1, updatedAt: timestamp, updatedBy: actor };
      const audit = createAuditEvent(payload.enabled ? 'Enable' : 'Disable', rule, previous, actor, timestamp, newId());
      await repository.persistRuleChange(rule, audit);
      return await changeResult(rule, audit);
    },

    async requestRuleRun(payload = {}, context) {
      const access = await authorize(context);
      const actor = access.accountId;
      const ruleId = requireRuleId(payload.id);
      const previous = await repository.getRule(ruleId);
      requireRecordAccess(access, previous);
      requireCurrentRule(previous, payload.expectedRevision);
      if (!previous.enabled) throw new Error('Enable the rule before requesting a manual run.');
      if (previous.manualRunRequest) throw new Error('A manual execution is already pending for this rule.');

      const configuration = normalizeConfiguration(await loadConfiguration() ?? {});
      if (!configuration.manualRuleExecutionEnabled) {
        throw new Error('Manual rule execution is disabled in Archive Vault Configuration.');
      }
      const dryRun = payload.dryRun === true;
      if (dryRun && !configuration.dryRunExecutionEnabled) {
        throw new Error('Dry-run execution is disabled in Archive Vault Configuration.');
      }

      const timestamp = now();
      const rule = {
        ...previous,
        manualRunRequest: {
          id: requireRequestId(payload.requestId),
          dryRun,
          requestedAt: timestamp,
          requestedBy: actor,
        },
        revision: previous.revision + 1,
        updatedAt: timestamp,
        updatedBy: actor,
      };
      const audit = createAuditEvent(dryRun ? 'Dry run requested' : 'Manual run requested', rule, previous, actor, timestamp, payload.requestId);
      await repository.persistRuleChange(rule, audit);
      return { rule: ruleToDto(rule) };
    },

    async deleteRule(payload = {}, context) {
      const access = await authorize(context);
      const actor = access.accountId;
      const ruleId = requireRuleId(payload.id);
      const previous = await repository.getRule(ruleId);
      requireRecordAccess(access, previous);
      requireCurrentRule(previous, payload.expectedRevision);
      const timestamp = now();
      const rule = {
        ...previous,
        enabled: false,
        deletedAt: timestamp,
        revision: previous.revision + 1,
        updatedAt: timestamp,
        updatedBy: actor,
      };
      const audit = createAuditEvent('Delete', rule, previous, actor, timestamp, newId());
      await repository.persistRuleChange(rule, audit);
      return await changeResult(rule, audit);
    },
  };
}

const service = createRuleService();
export const listRules = service.listRules;
export const listAudit = service.listAudit;
export const saveRule = service.saveRule;
export const setRuleEnabled = service.setRuleEnabled;
export const requestRuleRun = service.requestRuleRun;
export const deleteRule = service.deleteRule;
