import { createAuditEvent } from './audit.js';
import { ruleToDto } from './rule-dto.js';
import * as ruleRepository from './rule-repository.js';

const defaultNow = () => new Date().toISOString();
const defaultNewId = () => globalThis.crypto.randomUUID();

export class WorkerRuleInputError extends Error {}
export class WorkerRuleConflictError extends Error {}

function requireRuleId(value) {
  const ruleId = String(value ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(ruleId)) {
    throw new WorkerRuleInputError('A valid rule ID is required.');
  }
  return ruleId;
}

export function createWorkerRuleService({ repository = ruleRepository, now = defaultNow, newId = defaultNewId } = {}) {
  return {
    async consumeExportAllNextRun(payload = {}) {
      const ruleId = requireRuleId(payload.ruleId);
      const expectedRevision = payload.expectedRevision;
      if (!Number.isInteger(expectedRevision) || expectedRevision < 1) {
        throw new WorkerRuleInputError('A positive expected rule revision is required.');
      }
      const previous = await repository.getRule(ruleId);
      if (!previous || previous.deletedAt) throw new WorkerRuleInputError('This archival rule no longer exists.');

      // This also makes a retry idempotent when the first response was lost.
      if (previous.exportAllNextRun !== true) {
        return { rule: ruleToDto(previous), consumed: false };
      }
      if (previous.revision !== expectedRevision) {
        throw new WorkerRuleConflictError('The rule changed while its full export was running; the flag was not reset.');
      }

      const timestamp = now();
      const rule = {
        ...previous,
        exportAllNextRun: false,
        revision: previous.revision + 1,
        updatedAt: timestamp,
        updatedBy: 'aca-worker',
      };
      const audit = createAuditEvent('Full export consumed', rule, previous, 'aca-worker', timestamp, newId());
      await repository.persistRuleChange(rule, audit);
      return { rule: ruleToDto(rule), consumed: true };
    },

    async consumeManualRun(payload = {}) {
      const ruleId = requireRuleId(payload.ruleId);
      const requestId = requireRuleId(payload.requestId);
      const previous = await repository.getRule(ruleId);
      if (!previous || previous.deletedAt) throw new WorkerRuleInputError('This archival rule no longer exists.');
      if (!previous.manualRunRequest) return { rule: ruleToDto(previous), consumed: false };
      if (previous.manualRunRequest.id !== requestId) {
        throw new WorkerRuleConflictError('A newer manual execution request exists; it was not consumed.');
      }
      const timestamp = now();
      const rule = { ...previous, revision: previous.revision + 1, updatedAt: timestamp, updatedBy: 'aca-worker' };
      delete rule.manualRunRequest;
      const audit = createAuditEvent('Manual run consumed', rule, previous, 'aca-worker', timestamp, newId());
      await repository.persistRuleChange(rule, audit);
      return { rule: ruleToDto(rule), consumed: true };
    },
  };
}

const service = createWorkerRuleService();
export const consumeExportAllNextRun = service.consumeExportAllNextRun;
export const consumeManualRun = service.consumeManualRun;
