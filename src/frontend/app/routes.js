/**
 * Forge appends each manifest page route to the global-page URL. Keeping the
 * route mapping in one place prevents Jira sidebar navigation and Archive Vault's own
 * tabs from drifting apart.
 */
export const PAGE_ROUTES = Object.freeze({
  rules: '/my-rules',
  process: '/process-log',
  audit: '/audit-log',
  configuration: '/configuration',
});

/** @type {Map<string, string>} */
const PAGE_BY_ROUTE = new Map(
  Object.entries(PAGE_ROUTES).map(([page, route]) => [route, page]),
);

/**
 * Jira opens the global-page root when the user selects the app heading.
 * Treat that root, unknown paths, and trailing slashes as My Rules so users
 * always land on a useful page.
 *
 * @param {string | undefined} pathname
 */
export function pageFromPathname(pathname) {
  const normalized = pathname && pathname !== '/'
    ? `/${pathname.replace(/^\/+|\/+$/g, '')}`
    : '/';
  return PAGE_BY_ROUTE.get(normalized) ?? 'rules';
}
