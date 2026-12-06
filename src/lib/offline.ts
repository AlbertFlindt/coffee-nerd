// Shared by the pages and the service worker: how pages are kept for offline use.

/** Sent by the service worker when it keeps a copy: the server then takes no flash and sets no cookie. */
export const OFFLINE_COPY_HEADER = 'x-coffee-nerd-offline-copy';

/** What a change says when it cannot reach the server. */
export const NEEDS_CONNECTION = 'You are offline. This needs a connection, so nothing was changed.';

/**
 * A change that cannot reach the server answers as a form that failed without problems of its own, in
 * the form SvelteKit sends an action's data (devalue): the "Offline" line says why.
 */
export const NO_CHANGE_ACTION_DATA = JSON.stringify([{}]);

const DATA_SUFFIX = '/__data.json';

/**
 * "Choose a new password": while an account must replace its one-time password, every page and change
 * leads here (docs/SPEC.md §3, `user`). Never kept on the phone, and the phone keeps nothing meanwhile.
 */
export const CHOOSE_PASSWORD = '/choose-password';

/** The path of the page an address belongs to, without its data suffix or a trailing slash. */
function pageOf(pathname: string): string {
  const path = pathname.endsWith(DATA_SUFFIX)
    ? pathname.slice(0, -DATA_SUFFIX.length)
    : pathname.replace(/\/+$/, '');
  return path || '/';
}

/** Signing in and out, and the service worker's own addresses: never kept, nor their data. */
const PASSED_THROUGH = new Set([
  '/login',
  '/welcome',
  '/logout',
  '/health',
  '/offline',
  CHOOSE_PASSWORD
]);

/**
 * Whether the service worker leaves an address alone (never keeps it): signing in and out, choosing a
 * new password and its own list, also as their data (`/login/__data.json`) or with a trailing slash.
 */
export function isPassedThrough(pathname: string): boolean {
  return PASSED_THROUGH.has(pageOf(pathname));
}

/** The cache key of a page or its data: the path and its query in a fixed order, without SvelteKit's own. */
export function pageKey(url: URL): string {
  const query = [...url.searchParams].filter(([key]) => !key.startsWith('x-sveltekit-'));
  query.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  const search = new URLSearchParams(query).toString();
  return search ? `${url.pathname}?${search}` : url.pathname;
}

/** The address of a page's data, as SvelteKit loads it when moving between pages. */
export function dataUrl(page: string): string {
  const [path, search] = page.split('?');
  const data = `${path.replace(/\/$/, '')}${DATA_SUFFIX}`;
  return search ? `${data}?${search}` : data;
}

/** The page an address belongs to, its data or itself: "/journal/__data.json?bean=b1" → "/journal?bean=b1". */
export function pagePath(url: URL): string {
  const key = pageKey(url);
  const [path, search] = key.split('?');
  const page = path.endsWith(DATA_SUFFIX) ? path.slice(0, -DATA_SUFFIX.length) || '/' : path;
  return search ? `${page}?${search}` : page;
}

/**
 * Home, the Journal and the shot form are kept by the service worker itself, from copies without a
 * "Shot saved" bar; other pages are kept as they are opened.
 */
export function isKeptPage(pathname: string): boolean {
  const path = pathname.endsWith(DATA_SUFFIX)
    ? pathname.slice(0, -DATA_SUFFIX.length) || '/'
    : pathname;
  return path === '/' || path === '/journal' || path === '/shot/new';
}

/**
 * Administration is never kept on the phone: it lists the server's accounts, which is no use offline and
 * should not outlive the administrator's visit (its data too).
 */
export function isNeverKeptPage(pathname: string): boolean {
  const path = pathname.endsWith(DATA_SUFFIX) ? pathname.slice(0, -DATA_SUFFIX.length) : pathname;
  return path === '/settings/administration' || path.startsWith('/settings/administration/');
}

/**
 * A change that waits on the phone when it cannot reach the server: saving a shot, new or
 * edited, a score from the Rate sheet, and the waiting shots themselves on their way to the server.
 */
export function waitsOffline(url: URL): boolean {
  if (url.pathname === '/queue') return true;
  if (url.search === '?/save')
    return url.pathname === '/shot/new' || /^\/journal\/[^/]+\/edit$/.test(url.pathname);
  if (url.search === '?/rate') return url.pathname === '/' || url.pathname === '/journal';
  return false;
}

/** The files Settings hands out: they change nothing, so the kept pages need no refresh. */
export function isDownload(url: URL): boolean {
  return [
    '/settings/backup',
    '/settings/backup/automatic',
    '/settings/export-shots',
    '/settings/export-everything'
  ].includes(url.pathname);
}
