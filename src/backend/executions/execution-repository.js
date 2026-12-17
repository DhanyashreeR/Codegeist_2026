import { kvs, WhereConditions } from '@forge/kvs';

const EXECUTION_PREFIX = 'aca:execution:';
const EXECUTION_STATE_PREFIX = 'aca:execution-state:';
const EXECUTION_DETAIL_PREFIX = 'aca:execution-detail:';
const PAGE_SIZE = 100;
const DETAIL_CHUNK_SIZE = 100;

export const executionKey = executionId => `${EXECUTION_PREFIX}${executionId}`;
export const executionStateKey = (executionId, state) => `${EXECUTION_STATE_PREFIX}${executionId}:${state}`;
export const executionDetailKey = (executionId, index) => `${EXECUTION_DETAIL_PREFIX}${executionId}:${String(index).padStart(6, '0')}`;

export async function getExecution(executionId) {
  // Status updates can arrive from separate Forge invocations. Terminal and
  // running states therefore have independent keys, and terminal always wins
  // regardless of write order. The summary key remains the query index.
  return await kvs.get(executionStateKey(executionId, 'terminal'))
    ?? await kvs.get(executionStateKey(executionId, 'running'))
    ?? await kvs.get(executionKey(executionId));
}

export async function saveExecution(execution) {
  const { issueDetails = [], ...summary } = execution;
  const state = execution.status === 'Running' ? 'running' : 'terminal';
  if (state === 'terminal' && issueDetails.length) {
    const chunks = [];
    for (let offset = 0; offset < issueDetails.length; offset += DETAIL_CHUNK_SIZE) {
      chunks.push(issueDetails.slice(offset, offset + DETAIL_CHUNK_SIZE));
    }
    for (let offset = 0; offset < chunks.length; offset += 25) {
      let transaction = kvs.transact();
      chunks.slice(offset, offset + 25).forEach((items, index) => {
        transaction = transaction.set(executionDetailKey(execution.executionId, offset + index), { items });
      });
      await transaction.execute();
    }
  }
  await kvs.transact()
    .set(executionStateKey(execution.executionId, state), summary)
    .set(executionKey(execution.executionId), summary)
    .execute();
}

export async function listExecutionIssueDetails(executionId) {
  const items = [];
  let cursor;
  const prefix = `${EXECUTION_DETAIL_PREFIX}${executionId}:`;
  for (let pageNumber = 0; pageNumber < 100; pageNumber += 1) {
    let query = kvs.query().where('key', WhereConditions.beginsWith(prefix)).limit(PAGE_SIZE);
    if (cursor) query = query.cursor(cursor);
    const page = await query.getMany();
    for (const result of page.results) items.push(...(Array.isArray(result.value?.items) ? result.value.items : []));
    cursor = page.nextCursor;
    if (!cursor) return items;
  }
  throw new Error('Archive Vault execution issue details exceeded the pagination safety limit.');
}

export async function listExecutionPage(cursor) {
  let query = kvs.query().where('key', WhereConditions.beginsWith(EXECUTION_PREFIX)).limit(PAGE_SIZE);
  if (cursor) query = query.cursor(cursor);
  const page = await query.getMany();
  // Resolve each indexed execution through getExecution so a late Running
  // summary can never hide an already persisted terminal state.
  const items = await Promise.all(page.results.map(result => getExecution(result.value.executionId)));
  const enriched = await Promise.all(items.filter(Boolean).map(async item=>{
    if (!item.packageLocation?.startsWith('Forge ZIP')) return item;
    const receipt=await kvs.get('vault:receipt:'+item.executionId);
    return receipt ? {...item, delivery:receipt} : item;
  }));
  return { items: enriched, nextCursor: page.nextCursor };
}
