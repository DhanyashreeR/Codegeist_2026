import { canAccessRecord, requireAcaAccess, requireRecordAccess } from '../rules/authorization.js';
import { getRule } from '../rules/rule-repository.js';
import * as executionRepository from './execution-repository.js';

const EXECUTION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TERMINAL_STATUSES = new Set(['Succeeded', 'Failed']);
const STATUSES = new Set(['Running', ...TERMINAL_STATUSES]);
const ISSUE_STATUSES = new Set(['Archived', 'Skipped', 'Failed', 'Would archive']);

function requiredId(value, label) {
  const id = String(value ?? '').trim();
  if (!EXECUTION_ID.test(id)) throw new Error(`A valid ${label} is required.`);
  return id;
}

function isoTimestamp(value, label) {
  const text = String(value ?? '').trim();
  if (!text || Number.isNaN(Date.parse(text))) throw new Error(`${label} must be a valid timestamp.`);
  return new Date(text).toISOString();
}

function count(value, label) {
  if (!Number.isInteger(value) || value < 0) throw new Error(`${label} must be a non-negative integer.`);
  return value;
}

function limitedText(value, maximum, label, required = false) {
  const text = String(value ?? '').trim();
  if ((required && !text) || text.length > maximum) throw new Error(`${label} is invalid.`);
  return text;
}

const submissionFields = [
  'status', 'startedAt', 'endedAt', 'issuesFound', 'issuesProcessed', 'issuesArchived',
  'issuesSkipped', 'issuesFailed', 'attachmentsDownloaded', 'errors', 'error',
  'errorDetails', 'runDirectory', 'packageLocation',
  'dryRun', 'issueDetailCount', 'notification', 'destination',
];

function limitedTextArray(value, maximumItems, maximumLength, label) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > maximumItems) throw new Error(`${label} is invalid.`);
  return value.map(item => limitedText(item, maximumLength, label, true));
}

function executionIssueDetails(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10000) throw new Error('Issue details are invalid.');
  return value.map(detail => {
    if (!detail || typeof detail !== 'object') throw new Error('Issue details are invalid.');
    const status = limitedText(detail.status, 30, 'Issue detail status', true);
    if (!ISSUE_STATUSES.has(status)) throw new Error('Issue detail status is invalid.');
    return {
      issueKey: limitedText(detail.issueKey, 255, 'Issue key', true),
      updatedAt: limitedText(detail.updatedAt, 100, 'Issue updated date'),
      specialId: limitedText(detail.specialId, 1000, 'Issue special ID'),
      directory: limitedText(detail.directory, 1000, 'Issue directory'),
      status,
    };
  });
}

function sameSubmission(previous, candidate) {
  return submissionFields.every(field => JSON.stringify(previous[field] ?? '') === JSON.stringify(candidate[field] ?? ''));
}

export function executionToDto(execution) {
  return {
    id: execution.executionId,
    delivery: execution.delivery,
    ruleId: execution.ruleId,
    ruleDisplayId: execution.ruleDisplayId,
    ruleName: execution.ruleName,
    projectIds: execution.projectIds,
    status: execution.status,
    startedAt: execution.startedAt,
    endedAt: execution.endedAt,
    durationSeconds: execution.durationSeconds,
    found: execution.issuesFound ?? execution.issuesProcessed ?? 0,
    processed: execution.issuesProcessed,
    archived: execution.issuesArchived ?? execution.issuesProcessed ?? 0,
    skipped: execution.issuesSkipped ?? 0,
    failed: execution.issuesFailed ?? 0,
    exported: execution.attachmentsDownloaded,
    errors: execution.errors,
    error: execution.error,
    errorDetails: execution.errorDetails ?? (execution.error ? [execution.error] : []),
    runDirectory: execution.runDirectory,
    packageLocation: execution.packageLocation ?? '',
    dryRun: execution.dryRun === true,
    notification: execution.notification ?? '',
    destination: execution.destination ?? '',
    issueDetailCount: execution.issueDetailCount ?? 0,
    jql: execution.jql,
  };
}

export function createExecutionService({
  authorize = requireAcaAccess,
  rules = { getRule },
  repository = executionRepository,
} = {}) {
  return {
    async listExecutions(payload = {}, context) {
      const access = await authorize(context);
      const page = await repository.listExecutionPage(payload.cursor);
      return { ...page, items: page.items.filter(execution => canAccessRecord(access, execution)).map(executionToDto) };
    },

    async listExecutionIssueDetails(payload = {}, context) {
      const access = await authorize(context);
      const executionId = requiredId(payload.executionId, 'execution ID');
      const execution = requireRecordAccess(access, await repository.getExecution(executionId));
      return {
        executionId: execution.executionId,
        items: await repository.listExecutionIssueDetails(executionId),
      };
    },

    async recordExecution(payload = {}) {
      const executionId = requiredId(payload.executionId, 'execution ID');
      const ruleId = requiredId(payload.ruleId, 'rule ID');
      if (!STATUSES.has(payload.status)) throw new Error('Execution status must be Running, Succeeded, or Failed.');
      const startedAt = isoTimestamp(payload.startedAt, 'Start time');
      const endedAt = payload.status === 'Running' ? undefined : isoTimestamp(payload.endedAt, 'End time');
      if (endedAt && Date.parse(endedAt) < Date.parse(startedAt)) throw new Error('End time cannot be before start time.');

      const previous = await repository.getExecution(executionId);
      if (previous && previous.ruleId !== ruleId) throw new Error('Execution ID already belongs to another rule.');
      if (previous && previous.startedAt !== startedAt) throw new Error('Execution start time cannot be changed.');
      const issuesProcessed = count(payload.issuesProcessed ?? 0, 'Issues processed');
      const issuesFound = count(payload.issuesFound ?? issuesProcessed, 'Issues found');
      const issuesArchived = count(
        payload.issuesArchived ?? (payload.status === 'Succeeded' ? issuesProcessed : 0),
        'Issues archived',
      );
      const issuesSkipped = count(payload.issuesSkipped ?? 0, 'Issues skipped');
      const issuesFailed = count(
        payload.issuesFailed ?? (payload.status === 'Failed' ? Math.min(payload.errors ?? 0, issuesFound) : 0),
        'Issues failed',
      );
      if (issuesProcessed > issuesFound) throw new Error('Issues processed cannot exceed issues found.');
      if (issuesArchived > issuesProcessed) throw new Error('Issues archived cannot exceed issues processed.');
      if (issuesArchived + issuesSkipped + issuesFailed > issuesFound) {
        throw new Error('Archived, skipped, and failed issue counts cannot exceed issues found.');
      }
      const error = limitedText(payload.error, 2000, 'Error message');
      const issueDetails = executionIssueDetails(payload.issueDetails);
      const submitted = {
        status: payload.status,
        startedAt,
        endedAt,
        durationSeconds: endedAt ? Math.max(0, (Date.parse(endedAt) - Date.parse(startedAt)) / 1000) : undefined,
        issuesFound,
        issuesProcessed,
        issuesArchived,
        issuesSkipped,
        issuesFailed,
        attachmentsDownloaded: count(payload.attachmentsDownloaded ?? 0, 'Attachments downloaded'),
        errors: count(payload.errors ?? 0, 'Error count'),
        error,
        errorDetails: limitedTextArray(payload.errorDetails ?? (error ? [error] : []), 20, 500, 'Error details'),
        runDirectory: limitedText(payload.runDirectory, 1000, 'Run directory'),
        packageLocation: limitedText(
          payload.packageLocation ?? (payload.status === 'Succeeded' ? payload.runDirectory : ''),
          1000,
          'Package location',
        ),
        dryRun: payload.dryRun === true,
        notification: limitedText(payload.notification ?? '', 180, 'Notification'),
        destination: limitedText(payload.destination ?? '', 500, 'Destination'),
        issueDetailCount: issueDetails.length,
      };
      if (payload.status === 'Succeeded' && submitted.errors) throw new Error('A successful execution cannot contain errors.');
      if (payload.status === 'Failed' && submitted.errors < 1) throw new Error('A failed execution must contain at least one error.');

      // Identical retries are idempotent. Any different submission after a
      // terminal state is rejected, including a late Running update or a
      // conflicting duplicate of the same terminal status.
      if (previous && sameSubmission(previous, submitted)) return executionToDto(previous);
      if (previous && TERMINAL_STATUSES.has(previous.status)) {
        throw new Error('A completed execution cannot be updated by a duplicate or late submission.');
      }
      if (previous && payload.status === 'Running') {
        throw new Error('A running execution cannot be replaced by a conflicting duplicate submission.');
      }

      const rule = previous ? undefined : await rules.getRule(ruleId);
      if (!previous && !rule) throw new Error('The archival rule does not exist.');
      const execution = {
        executionId,
        ruleId,
        ruleDisplayId: previous?.ruleDisplayId ?? rule?.displayId,
        // Preserve the snapshot captured when the run began even if the rule
        // is edited or deleted before its terminal update arrives.
        ruleName: previous?.ruleName ?? String(rule.name ?? ''),
        projectIds: previous?.projectIds ?? (Array.isArray(rule.projectIds) ? [...rule.projectIds] : []),
        jql: previous?.jql ?? limitedText(rule.jql, 10000, 'Rule JQL'),
        ...submitted,
        issueDetails,
        updatedAt: new Date().toISOString(),
      };
      await repository.saveExecution(execution);
      return executionToDto(execution);
    },
  };
}

const service = createExecutionService();
export const listExecutions = service.listExecutions;
export const listExecutionIssueDetails = service.listExecutionIssueDetails;
export const recordExecution = service.recordExecution;
