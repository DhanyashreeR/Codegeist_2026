import {assistant} from '../assistant/actions.js';
import {kvs} from '@forge/kvs';
import {requireAcaAccess,requireRecordAccess} from '../rules/authorization.js';
import {getExecution} from '../executions/execution-repository.js';

import { makeResolver } from '@forge/resolver';
import { deleteRule, listAudit, listRules, saveRule, setRuleEnabled } from '../rules/rule-service.js';
import { listExecutionIssueDetails, listExecutions } from '../executions/execution-service.js';
import { getConfiguration, listConfigurationAudit, saveConfiguration } from '../configuration/configuration-service.js';
import { getAccessSummary } from '../rules/authorization.js';

import {start,artifact,automation} from '../executions/jobs.js';
async function favorites({context,payload}){
  const access=await requireAcaAccess(context);
  const key='archiva:favorites:'+access.accountId;
  const ids=/** @type {string[]} */(await kvs.get(key)||[]);
  if(!payload?.id)return ids;
  const {id,star}=payload;
  if(!/^[a-f0-9-]{36}$/.test(id)||typeof star!=='boolean')throw Error('Invalid favorite.');
  if(star){
    const row=requireRecordAccess(access,await getExecution(id));
    if(row.dryRun||row.status!=='Succeeded'||!row.packageLocation?.startsWith('Forge ZIP'))throw Error('Archive unavailable.');
  }
  const next=ids.filter(value=>value!==id);
  if(star)next.unshift(id);
  if(next.length>1000)throw Error('Remove a favorite first.');
  await kvs.set(key,next);
  return next;
}
import {assets} from '../assets/service.js';
import { signedInOnly } from './signed-in.js';
export const handler = makeResolver(signedInOnly({
  'archiva:assets':assets,
  'archiva:assistant': assistant,
  'archiva:favorites': favorites,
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
}));
