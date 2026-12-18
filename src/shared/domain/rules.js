export const weekdayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const frequencyOptions = ['daily', 'weekly', 'monthly'];
export const attachmentOptions = ['export', 'skip'];
export const selectionOptions = ['filter', 'jql'];
export const approvedDestinationIds = ['ACA_ARCHIVE'];
export const supportedTimezones = ['Europe/Berlin', 'Asia/Kolkata'];

const text = (value, _maximum) => String(value ?? '').trim();
const integer = (value, fallback) => Number.isInteger(Number(value)) ? Number(value) : fallback;

export function newRule() {
  const detectedZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const defaultTimezone = supportedTimezones.includes(detectedZone) ? detectedZone : 'Asia/Kolkata';
  return {
    name: '', scope: 'project', projectIds: [], frequency: 'daily', weekdays: [1], monthDay: 1,
    time: '10:00', timezone: defaultTimezone, selection: 'filter', jql: '', filterId: '',
    assetMode:'off',assetSchema:'',assetAql:'',assetMetadata:false,
    destinationId: 'ACA_ARCHIVE', exportPath: '', attachmentHandling: 'export', exportIssueHistory: false, metadataField: '',
    description: '', enabled: true, exportAllNextRun: false,
  };
}

// The same allow-listing normalizer runs in the UI and in the resolver. The
// resolver is authoritative because invoke payloads must always be untrusted.
export function normalizeRule(input = {}) {
  const draft = /** @type {Record<string, any>} */ (input && typeof input === 'object' && !Array.isArray(input) ? input : {});
  const projectIds = Array.isArray(draft.projectIds) ? draft.projectIds : [];
  const weekdays = Array.isArray(draft.weekdays) ? draft.weekdays : [];
  const normalizedProjects = [...new Set(projectIds.map(value => text(value, 100)).filter(Boolean))];
  const normalizedWeekdays = [...new Set(weekdays.map(value => integer(value, -1)))].sort((a, b) => a - b);
  return {
    name: text(draft.name),
    scope: normalizedProjects.length > 1 ? 'global' : 'project',
    projectIds: normalizedProjects,
    frequency: text(draft.frequency || 'daily', 20).toLowerCase(),
    weekdays: normalizedWeekdays,
    monthDay: integer(draft.monthDay, 1),
    time: text(draft.time || '10:00', 5),
    timezone: text(draft.timezone || 'Asia/Kolkata', 100),
    selection: text(draft.selection || 'filter', 20).toLowerCase(),
    jql: text(draft.jql, 10000),
    filterId: text(draft.filterId, 100),
    destinationId: text(draft.destinationId || 'ACA_ARCHIVE', 100),
    // Accept the former relativeSubfolder field so existing rules remain
    // editable. They must be updated to a complete export path before a
    // subsequent save or worker execution.
    exportPath: text(draft.exportPath || draft.relativeSubfolder, 500),
    attachmentHandling: text(draft.attachmentHandling || 'export', 20).toLowerCase(),
    assetMode:text(draft.assetMode||'off'),assetSchema:text(draft.assetSchema),assetAql:text(draft.assetAql),assetMetadata:draft.assetMetadata===true,
    exportIssueHistory: Boolean(draft.exportIssueHistory),
    metadataField: text(draft.metadataField, 255),
    description: text(draft.description, 2000),
    enabled: Boolean(draft.enabled),
    exportAllNextRun: Boolean(draft.exportAllNextRun),
  };
}

export function validateRule(rule) {
  const errors = /** @type {Record<string, string>} */ ({});
  if (!rule.name || rule.name.length > 120) errors.name = 'Enter a rule name of at most 120 characters.';
  if (!Array.isArray(rule.projectIds) || !rule.projectIds.length || rule.projectIds.length > 100 || rule.projectIds.some(id => !id || id.length > 100)) errors.projects = 'Select between 1 and 100 valid Jira projects.';
  if (!frequencyOptions.includes(rule.frequency)) errors.frequency = 'Select a supported frequency.';
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(rule.time)) errors.time = 'Enter a valid run time.';
  if (!supportedTimezones.includes(rule.timezone)) errors.timezone = 'Select Germany or India timezone.';
  if (rule.frequency === 'weekly' && (!rule.weekdays.length || rule.weekdays.some(day => !Number.isInteger(day) || day < 0 || day > 6))) errors.weekdays = 'Choose at least one weekday.';
  if (rule.frequency === 'monthly' && (!Number.isInteger(rule.monthDay) || rule.monthDay < 1 || rule.monthDay > 31)) errors.monthDay = 'Choose a day between 1 and 31.';
  if (!selectionOptions.includes(rule.selection)) errors.selection = 'Select a supported issue-selection method.';
  if (!rule.jql || rule.jql.length > 10000) errors.jql = 'Enter JQL of at most 10,000 characters or select a saved Jira filter.';
  if (rule.selection === 'filter' && (!rule.filterId || rule.filterId.length > 100)) errors.filterId = 'Choose a valid saved Jira filter.';
  if (!approvedDestinationIds.includes(rule.destinationId)) errors.destinationId = 'Select an approved archive destination.';
  if (!validExportPath(rule.exportPath)) errors.exportPath = 'Enter an absolute folder, network share or HTTPS destination (up to 500 characters). Remove credentials, unsafe segments or access tokens.';
  if(!['off','inspect','protect','retired'].includes(rule.assetMode||'off')||!/^\d{0,20}$/.test(rule.assetSchema||'')||(rule.assetAql||'').length>1000)errors.assetMode='Invalid asset policy, schema or AQL.';
  if (!attachmentOptions.includes(rule.attachmentHandling)) errors.attachmentHandling = 'Select attachment handling.';
  if (rule.metadataField.length > 255) errors.metadataField = 'Select a valid metadata custom field.';
  if (!rule.description || rule.description.length > 2000) errors.description = 'Enter a description of at most 2,000 characters.';
  return errors;
}

export function firstValidationError(rule) {
  const errors = validateRule(rule);
  const message = Object.values(errors)[0];
  if (message) throw new Error(message);
}

export function formatScheduleTime(value) {
  const match = /^(\d{2}):(\d{2})$/.exec(String(value ?? ''));
  if (!match) return String(value ?? '');
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) return String(value ?? '');
  const period = hour < 12 ? 'AM' : 'PM';
  return `${hour % 12 || 12}:${match[2]} ${period}`;
}

export function describeSchedule(rule) {
  const frequency = rule.frequency === 'daily' ? 'Daily' : rule.frequency === 'weekly'
    ? rule.weekdays.map(day => weekdayNames[day].slice(0, 3)).join(', ')
    : `Monthly · day ${rule.monthDay}`;
  return `${frequency} at ${formatScheduleTime(rule.time)} · ${rule.timezone}`;
}

export function describeIssueSelection(rule, filters = []) {
  if (rule.selection !== 'filter') return `JQL: ${rule.jql}`;
  const filterId = String(rule.filterId ?? '').trim();
  const filter = filters.find(candidate => String(candidate.id) === filterId);
  if (filter) return `Filter: ${filter.name} (${filterId})`;
  return filterId ? `Filter ID: ${filterId}` : 'Filter: unavailable';
}

export function validExportPath(value) {
  const path = String(value ?? '').trim();
  if (path === "zip") return true;
  if (!path || path.length > 500 || /[\x00-\x1f\x7f]/.test(path)) return false;
  const partsOK = parts => parts.every(p => p && p.trim() && !/^\s*\.{1,2}\s*$/.test(p));
  if (/^https:\/\//i.test(path)) {
    try {
      const url = new URL(path);
      if (url.username || url.password || /[\s\\]/.test(path) || !/^https:\/\/[^/?#@]+\//i.test(path)) return false;
      if (Array.from(url.searchParams.keys()).some(k => /token|signature|secret|password|^sig$|^authkey$|^key$/i.test(k))) return false;
      const raw = path.slice(8).split(/[?#]/)[0].split('/').slice(1);
      if (raw.at(-1) === '') raw.pop();
      return raw.length > 0 && partsOK(raw.map(part => {
        const decoded = decodeURIComponent(part);
        return /[\/\\\x00-\x1f\x7f]|%[a-f0-9]{2}/i.test(decoded) ? '' : decoded;
      }));
    } catch { return false; }
  }
  const normal = path.replace(/\\/g, '/').replace(/\/$/, '');
  const unc = path.startsWith('\\\\') || path.startsWith('//');
  if (unc || /^[a-z]:\//i.test(normal)) {
    const parts = normal.slice(unc ? 2 : 3).split('/');
    return parts.length >= (unc ? 2 : 1) && partsOK(parts) &&
      parts.every(p => !/[<>:"|?*]|[. ]$|^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p));
  }
  return path.startsWith('/') && !path.includes('\\') && partsOK(normal.slice(1).split('/'));
}