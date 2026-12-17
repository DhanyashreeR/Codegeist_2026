import { randomUUID } from 'node:crypto';
import { defaultConfiguration, firstConfigurationError, normalizeConfiguration } from '../../shared/domain/configuration.js';
import { requireSiteAdmin } from '../rules/authorization.js';
import * as configurationRepository from './configuration-repository.js';
import { getRule } from '../rules/rule-repository.js';
import { configurationAuditToDto, createConfigurationAudit } from './configuration-audit.js';

const defaultNow = () => new Date().toISOString();

function toDto(record) {
  return {
    ...defaultConfiguration,
    ...(record ? normalizeConfiguration(record) : {}),
    revision: record?.revision ?? 0,
    updatedAt: record?.updatedAt,
    updatedBy: record?.updatedBy,
  };
}

export function createConfigurationService({ authorize = requireSiteAdmin, repository = configurationRepository, loadRule = getRule, now = defaultNow, newId = randomUUID } = {}) {
  return {
    async getConfiguration(_payload = {}, context) {
      await authorize(context);
      return toDto(await repository.getConfiguration());
    },

    async saveConfiguration(payload = {}, context) {
      const access = await authorize(context);
      const previous = await repository.getConfiguration();
      const expectedRevision = Number(payload.expectedRevision);
      const currentRevision = previous?.revision ?? 0;
      if (!Number.isInteger(expectedRevision) || expectedRevision !== currentRevision) {
        throw new Error('Configuration changed after you opened it. Reload Archive Vault and try again.');
      }
      const settings = normalizeConfiguration(payload.configuration);
      firstConfigurationError(settings);
      const robustnessRules = await Promise.all(settings.robustnessRuleIds.map(ruleId => loadRule(ruleId)));
      if (robustnessRules.some(rule => !rule || rule.deletedAt)) throw new Error('A selected robustness-check rule does not exist.');
      const timestamp = now();
      const record = {
        ...settings,
        schemaVersion: 1,
        revision: currentRevision + 1,
        updatedAt: timestamp,
        updatedBy: access.accountId,
      };
      const audit = createConfigurationAudit(
        normalizeConfiguration(previous ?? {}),
        settings,
        access.accountId,
        timestamp,
        newId(),
      );
      if (audit.changes.length && repository.persistConfigurationChange) {
        await repository.persistConfigurationChange(record, audit);
      } else {
        await repository.saveConfiguration(record);
      }
      return { ...toDto(record), audit: audit.changes.length ? configurationAuditToDto(audit) : undefined };
    },

    async listConfigurationAudit(payload = {}, context) {
      await authorize(context);
      const page = await repository.listConfigurationAuditPage(payload.cursor);
      return { ...page, items: page.items.map(configurationAuditToDto) };
    },
  };
}

const service = createConfigurationService();
export const getConfiguration = service.getConfiguration;
export const saveConfiguration = service.saveConfiguration;
export const listConfigurationAudit = service.listConfigurationAudit;
