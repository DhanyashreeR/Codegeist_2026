import { normalizeConfiguration } from '../../shared/domain/configuration.js';
import { getConfiguration } from '../configuration/configuration-repository.js';
import { deleteAuditOlderThan } from '../rules/rule-repository.js';
import { deleteConfigurationAuditOlderThan } from '../configuration/configuration-repository.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export function retentionCutoff(now, retentionDays) {
  return new Date(now.getTime() - (retentionDays * DAY_MS));
}

export function createAuditRetentionHandler({
  loadConfiguration = getConfiguration,
  removeOlderThan = deleteAuditOlderThan,
  removeConfigurationOlderThan = deleteConfigurationAuditOlderThan,
  now = () => new Date(),
  logger = console,
} = {}) {
  return async function auditRetentionHandler() {
    const configuration = normalizeConfiguration(await loadConfiguration() ?? {});
    const cutoff = retentionCutoff(now(), configuration.auditRetentionDays);
    const deleted = await removeOlderThan(cutoff) + await removeConfigurationOlderThan(cutoff);
    logger.info(`Archive Vault audit retention removed ${deleted} entries older than ${cutoff.toISOString()}.`);
    return { deleted, cutoff: cutoff.toISOString() };
  };
}

export const handler = createAuditRetentionHandler();
