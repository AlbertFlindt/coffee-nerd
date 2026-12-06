import { building } from '$app/env';
import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { hasAccount } from '#lib/server/auth/account.ts';
import { isCrossSiteWrite } from '#lib/server/auth/csrf.ts';
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from '#lib/server/auth/session.ts';
import { proxyUserOf, userByProxyUser } from '#lib/server/auth/single-sign-on.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { CHOOSE_PASSWORD, OFFLINE_COPY_HEADER } from '#lib/offline.ts';

// Open the database, apply migrations and read the sign-in settings at startup, so a broken database
// or a half-set single sign-on fails fast.
export const init: ServerInit = () => {
  if (building) return;
  getDb();
  ssoConfig();
};

export const handle: Handle = async ({ event, resolve }) => {
  const { pathname } = event.url;
  if (isCrossSiteWrite(event.request))
    return new Response('Cross-site form submissions are refused.', { status: 403 });
  if (pathname === '/health') return resolve(event);

  // A copy the service worker keeps for offline use changes nothing on the server or the phone.
  event.locals.offlineCopy = event.request.headers.get(OFFLINE_COPY_HEADER) === '1';
  if (event.locals.offlineCopy) {
    const response = await respond({ event, resolve });
    response.headers.delete('set-cookie');
    return response;
  }
  return respond({ event, resolve });
};

const respond: Handle = async ({ event, resolve }) => {
  const { pathname } = event.url;
  const db = getDb();
  const token = event.cookies.get(SESSION_COOKIE);
  event.locals.user = token ? validateSession(db, token, Date.now()) : null;
  // The cookie is renewed with the session, so a phone in daily use stays signed in.
  if (event.locals.user && token)
    event.cookies.set(SESSION_COOKIE, token, sessionCookieOptions(event.request));

  // Without a session, a sign-in proxy that names the linked account signs in this one request; no
  // session is kept, so signing out at the proxy, or another user there, counts at once
  // (docs/SPEC.md §3, `user`).
  if (!event.locals.user) {
    const proxied = proxyUserOf(ssoConfig().proxy, event.request.headers, event.getClientAddress());
    event.locals.user = proxied ? userByProxyUser(db, proxied) : null;
  }

  if (event.locals.user) {
    // Signed in with a one-time password: every page and every change, whichever way the account
    // signed in, leads to choosing a new password until one is set; signing out still works.
    if (event.locals.user.mustChangePassword) {
      if (pathname !== CHOOSE_PASSWORD && pathname !== '/logout') redirect(303, CHOOSE_PASSWORD);
      return resolve(event);
    }
    if (pathname === '/login' || pathname === '/welcome' || pathname === CHOOSE_PASSWORD)
      redirect(303, '/');
    return resolve(event);
  }
  // Everything except /health needs the account. First run: create it; afterwards: sign in, with the
  // password or through single sign-on (/login/oidc and its callback).
  if (!hasAccount(db)) {
    if (pathname !== '/welcome') redirect(303, '/welcome');
  } else if (pathname !== '/login' && !pathname.startsWith('/login/oidc')) redirect(303, '/login');
  return resolve(event);
};
