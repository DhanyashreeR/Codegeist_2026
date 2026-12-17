const text = value => String(value ?? '').trim();
const integer = (value, fallback) => Number.isInteger(Number(value)) ? Number(value) : fallback;

export const defaultConfiguration = Object.freeze({
  fileSharePath: '',
  technicalUser: '',
  manualRuleExecutionEnabled: false,
  dryRunExecutionEnabled: false,
  recentExecutionCount: 5,
  errorMailRecipients: [],
  robustnessRuleIds: [],
  adminGroups: [],
  auditRetentionDays: 730,
  allowedJiraBaseUrl: '',
  helpUrl: '',
  documentationUrl: '',
});

function uniqueTextList(value) {
  const values = Array.isArray(value) ? value : String(value ?? '').split(/[;,\n]/);
  return [...new Set(values.map(text).filter(Boolean))];
}

function normalizedHttpsUrl(value) {
  const candidate = text(value);
  if (!candidate) return '';
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' ? url.toString().replace(/\/$/, '') : candidate;
  } catch {
    return candidate;
  }
}

// Both the browser and resolver use this allow-listing normalizer. The resolver
// remains authoritative because invoke payloads must never be trusted.
export function normalizeConfiguration(input = {}) {
  const draft = /** @type {Record<string, any>} */ (input && typeof input === 'object' && !Array.isArray(input) ? input : {});
  return {
    fileSharePath: text(draft.fileSharePath || defaultConfiguration.fileSharePath),
    technicalUser: text(draft.technicalUser),
    manualRuleExecutionEnabled: draft.manualRuleExecutionEnabled === true,
    dryRunExecutionEnabled: draft.dryRunExecutionEnabled === true,
    recentExecutionCount: integer(draft.recentExecutionCount, defaultConfiguration.recentExecutionCount),
    errorMailRecipients: uniqueTextList(draft.errorMailRecipients),
    // Migrate the former single-value setting without losing an existing selection.
    robustnessRuleIds: uniqueTextList(
      Array.isArray(draft.robustnessRuleIds) ? draft.robustnessRuleIds : draft.robustnessRuleId,
    ),
    adminGroups: uniqueTextList(draft.adminGroups),
    auditRetentionDays: integer(draft.auditRetentionDays, defaultConfiguration.auditRetentionDays),
    allowedJiraBaseUrl: normalizedHttpsUrl(draft.allowedJiraBaseUrl),
    helpUrl: normalizedHttpsUrl(draft.helpUrl),
    documentationUrl: normalizedHttpsUrl(draft.documentationUrl),
  };
}

function validHttpsUrl(value) {
  if (!value) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

import { validExportPath } from './rules.js';
export function validateConfiguration(configuration) {
  const errors = /** @type {Record<string, string>} */ ({});
  // Default for new rules only. The
  // worker uses the complete exportPath stored on each individual rule.
  if (configuration.fileSharePath && !validExportPath(configuration.fileSharePath)) {
    errors.fileSharePath = 'Enter an absolute folder, network share or HTTPS destination.';
  }
  if (configuration.technicalUser && (configuration.technicalUser.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(configuration.technicalUser))) {
    errors.technicalUser = 'Enter the technical Jira service-account email address.';
  }
  if (!Number.isInteger(configuration.recentExecutionCount) || configuration.recentExecutionCount < 1 || configuration.recentExecutionCount > 20) errors.recentExecutionCount = 'Choose between 1 and 20 executions.';
  if (configuration.errorMailRecipients.length > 20 || configuration.errorMailRecipients.some(value => value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value))) errors.errorMailRecipients = 'Enter at most 20 valid email addresses.';
  if (configuration.robustnessRuleIds.length > 20 || configuration.robustnessRuleIds.some(value => !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value))) {
    errors.robustnessRuleIds = 'Select at most 20 existing Archive Vault rules.';
  }
  if (configuration.adminGroups.length > 20 || configuration.adminGroups.some(value => value.length > 120)) errors.adminGroups = 'Enter at most 20 valid Jira group names.';
  if (!Number.isInteger(configuration.auditRetentionDays) || configuration.auditRetentionDays < 1 || configuration.auditRetentionDays > 3650) errors.auditRetentionDays = 'Choose between 1 and 3,650 days.';
  for (const [field, label] of [['allowedJiraBaseUrl', 'Jira Base URL'], ['helpUrl', 'Help URL'], ['documentationUrl', 'Documentation URL']]) {
    if (!validHttpsUrl(configuration[field])) errors[field] = `${label} must be a valid HTTPS URL.`;
  }
  return errors;
}

export function firstConfigurationError(configuration) {
  const message = Object.values(validateConfiguration(configuration))[0];
  if (message) throw new Error(message);
}
