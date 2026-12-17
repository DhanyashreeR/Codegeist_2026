import { makeResolver } from '@forge/resolver';
import { deleteRule, listAudit, listRules, saveRule, setRuleEnabled } from '../rules/rule-service.js';
import { listExecutionIssueDetails, listExecutions } from '../executions/execution-service.js';
import { getConfiguration, listConfigurationAudit, saveConfiguration } from '../configuration/configuration-service.js';
import { getAccessSummary } from '../rules/authorization.js';

import {start,artifact,automation} from '../executions/jobs.js';
export const handler = makeResolver({
  'access:get': ({ payload, context }) => getAccessSummary(payload, context),
  'rules:list': ({ payload, context }) => listRules(payload, context),
  'rules:save': ({ payload, context }) => saveRule(payload, context),
  'rules:set-enabled': ({ payload, context }) => setRuleEnabled(payload, context),
  'rules:request-run': start,
  'vault:artifact': artifact,
  'vault:automation': automation,
  'rules:delete': ({ payload, context }) => deleteRule(payload, context),
  'audit:list': ({ payload, context }) => listAudit(payload, context),
  'executions:list': ({ payload, context }) => listExecutions(payload, context),
  'executions:details': ({ payload, context }) => listExecutionIssueDetails(payload, context),
  'configuration:get': ({ payload, context }) => getConfiguration(payload, context),
  'configuration:save': ({ payload, context }) => saveConfiguration(payload, context),
  'configuration-audit:list': ({ payload, context }) => listConfigurationAudit(payload, context),
});
