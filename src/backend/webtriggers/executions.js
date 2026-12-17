import { timingSafeEqual } from 'node:crypto';
import { recordExecution } from '../executions/execution-service.js';

const JSON_HEADERS = { 'Content-Type': ['application/json; charset=utf-8'] };

function json(statusCode, body) {
  return { statusCode, headers: JSON_HEADERS, body: JSON.stringify(body) };
}

function bearerToken(request) {
  const headers = request?.headers && typeof request.headers === 'object' ? request.headers : {};
  const entry = Object.entries(headers).find(([name]) => name.toLowerCase() === 'authorization');
  const value = Array.isArray(entry?.[1]) ? String(entry[1][0] ?? '') : String(entry?.[1] ?? '');
  return /^Bearer\s+(.+)$/i.exec(value.trim())?.[1] || '';
}

function secretsMatch(provided, expected) {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  return left.length === right.length && timingSafeEqual(left, right);
}

function parseBody(request) {
  if (request?.body && typeof request.body === 'object') return request.body;
  try { return JSON.parse(String(request?.body ?? '')); }
  catch { throw new Error('Request body must contain valid JSON.'); }
}

export function createExecutionWebtrigger({
  configuredSecret = process.env.ACA_WEBTRIGGER_SECRET,
  record = recordExecution,
  logger = console,
} = {}) {
  return async function executionWebtrigger(request) {
    if (!configuredSecret) {
      logger.error('ACA_WEBTRIGGER_SECRET is not configured for this Forge environment.');
      return json(500, { error: 'Web trigger authentication is not configured.' });
    }
    const providedSecret = bearerToken(request);
    if (!providedSecret) return json(401, { error: 'Bearer authentication is required.' });
    if (!secretsMatch(providedSecret, configuredSecret)) return json(403, { error: 'Authentication failed.' });
    if (String(request?.method ?? 'POST').toUpperCase() !== 'POST') return json(405, { error: 'POST is required.' });

    try {
      const execution = await record(parseBody(request));
      return json(200, { execution });
    } catch (error) {
      if (error instanceof SyntaxError || /required|must|invalid|cannot|does not exist|belongs/.test(String(error?.message))) {
        return json(400, { error: error.message });
      }
      logger.error('Archive Vault execution web trigger failed.', error);
      return json(500, { error: 'Unable to record execution log.' });
    }
  };
}

export const handler = createExecutionWebtrigger();
