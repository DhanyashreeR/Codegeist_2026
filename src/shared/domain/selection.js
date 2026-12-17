export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_ITEMS = 50;
export function scopedQuery(rule) {
  const ids = rule.projectIds;
  if (!Array.isArray(ids) || !ids.length || ids.some(id => !/^\d+$/.test(id))) throw Error('Select valid Jira projects.');
  let raw = rule.jql.trim();
  if (rule.selection === 'filter') {
    if (!/^\d+$/.test(rule.filterId)) throw Error('Invalid filter ID.');
    raw = 'filter = ' + rule.filterId;
  }
  const sort = raw.match(/\border\s+by\s+[\w.\[\] ,"_-]+$/i);
  const clause = sort ? raw.slice(0,sort.index).trim() : raw;
  return 'project in (' + ids.join(',') + ')' + (clause ? ' AND (' + clause + ')' : '') + (sort ? ' '+sort[0] : '');
}
