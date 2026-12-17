import { timingSafeEqual } from 'node:crypto';
import { ruleToDto } from '../rules/rule-dto.js';
import { listRulePage } from '../rules/rule-repository.js';
import { getConfiguration as readConfiguration } from '../configuration/configuration-repository.js';
import { normalizeConfiguration } from '../../shared/domain/configuration.js';
import {
  consumeExportAllNextRun,
  consumeManualRun,
  WorkerRuleConflictError,
  WorkerRuleInputError,
} from '../rules/worker-rule-service.js';

const JSON_HEADERS = { 'Content-Type': ['application/json; charset=utf-8'] };
const MAX_PAGES = 100;

function json(statusCode, body) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

function headerValues(headers, requestedName) {
  if (!headers || typeof headers !== 'object') return [];
  const entry = Object.entries(headers).find(([name]) => name.toLowerCase() === requestedName.toLowerCase());
  if (!entry) return [];
  return Array.isArray(entry[1]) ? entry[1].map(String) : [String(entry[1])];
}

function bearerToken(request) {
  const value = headerValues(request?.headers, 'authorization')[0] || '';
  const match = /^Bearer\s+(.+)$/i.exec(value.trim());
  return match?.[1] || '';
}

function secretsMatch(provided, expected) {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function parseBody(request) {
  if (request?.body && typeof request.body === 'object') return request.body;
  try { return JSON.parse(String(request?.body ?? '')); }
  catch { throw new WorkerRuleInputError('Request body must contain valid JSON.'); }
}

async function collectRules(listPage) {
  const rules = [];
  let cursor;
  for (let pageNumber = 0; pageNumber < MAX_PAGES; pageNumber += 1) {
    const page = await listPage(cursor);
    rules.push(...page.items.map(ruleToDto));
    cursor = page.nextCursor;
    if (!cursor) return rules.sort((left, right) => left.id.localeCompare(right.id));
  }
  throw new Error('Archive Vault rule retrieval exceeded the pagination safety limit.');
}

export function createRulesWebtrigger({
  configuredSecret = process.env.ACA_WEBTRIGGER_SECRET,
  listPage = listRulePage,
  getConfiguration = readConfiguration,
  consumeFullExport = consumeExportAllNextRun,
  consumeManualExecution = consumeManualRun,
  logger = console,
} = {}) {
  return async function rulesWebtrigger(request) {
    if (!configuredSecret) {
      logger.error('ACA_WEBTRIGGER_SECRET is not configured for this Forge environment.');
      return json(500, { error: 'Web trigger authentication is not configured.' });
    }

    const providedSecret = bearerToken(request);
    if (!providedSecret) return json(401, { error: 'Bearer authentication is required.' });
    if (!secretsMatch(providedSecret, configuredSecret)) return json(403, { error: 'Authentication failed.' });

    const method = String(request?.method ?? 'GET').toUpperCase();
    if (method === 'POST') {
      try {
        const payload = parseBody(request);
        const result = payload.action === 'consumeExportAllNextRun'
          ? await consumeFullExport(payload)
          : payload.action === 'consumeManualRun'
            ? await consumeManualExecution(payload)
            : (() => { throw new WorkerRuleInputError('Unsupported worker rule action.'); })();
        return json(200, result);
      } catch (error) {
        if (error instanceof WorkerRuleInputError) return json(400, { error: error.message });
        if (error instanceof WorkerRuleConflictError) return json(409, { error: error.message });
        logger.error('Archive Vault web trigger failed to update a worker rule.', error);
        return json(500, { error: 'Unable to update archival rule.' });
      }
    }
    if (method !== 'GET') return json(405, { error: 'GET or POST is required.' });

    try {
      const [rules, storedConfiguration] = await Promise.all([collectRules(listPage), getConfiguration()]);
      const configuration = normalizeConfiguration(storedConfiguration);
      // Only operational, non-secret settings required by EC2 cross the web
      // trigger boundary. Credentials remain in encrypted runtime settings.
      return json(200, {
        rules,
        configuration: {
          allowedJiraBaseUrl: configuration.allowedJiraBaseUrl,
          technicalUser: configuration.technicalUser,
          errorMailRecipients: configuration.errorMailRecipients,
          robustnessRuleIds: configuration.robustnessRuleIds,
          manualRuleExecutionEnabled: configuration.manualRuleExecutionEnabled,
          dryRunExecutionEnabled: configuration.dryRunExecutionEnabled,
        },
      });
    } catch (error) {
      logger.error('Archive Vault web trigger failed to retrieve rules.', error);
      return json(500, { error: 'Unable to retrieve archival rules.' });
    }
  };
}

export const handler = createRulesWebtrigger();
