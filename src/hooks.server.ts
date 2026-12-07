import { building } from '$app/env';
import { redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { hasAccount, makeSsoAccount } from '#lib/server/auth/account.ts';
import { isCrossSiteWrite } from '#lib/server/auth/csrf.ts';
import { SESSION_COOKIE, sessionCookieOptions, validateSession } from '#lib/server/auth/session.ts';
import { proxyUserOf, userByProxyUser } from '#lib/server/auth/single-sign-on.ts';
import { passwordSignInOn, ssoMakesAccounts } from '#lib/server/auth/server-settings.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import { automaticBackups } from '#lib/server/backups/automatic.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { firstStep, stepUrl } from '#lib/server/first-run.ts';
import { CHOOSE_PASSWORD, OFFLINE_COPY_HEADER } from '#lib/offline.ts';

// Open the database, apply migrations and read the sign-in settings at startup, so a broken database
// or a half-set single sign-on fails fast. Then the automatic backups start (never in the build or in
// Vitest, which do not run this either way).
export const init: ServerInit = () => {
  if (building || process.env.VITEST) return;
  getDb();
  ssoConfig();
  try {
    automaticBackups.start();
  } catch (problem) {
    // Backups never keep the server from starting; Administration shows what they lack.
    console.error('Automatic backups could not start', problem);
  }
};

export const handle: Handle = async ({ event, resolve }) => {
  const { pathname } = event.url;
  if (isCrossSiteWrite(event.request))
    return new Response('Cross-site form submissions are refused.', { status: 403 });
  if (pathname === '/health') return resolve(event);
  // The read-only API signs in with its own token on each request, never with the session cookie.
  if (pathname.startsWith('/api/')) return resolve(event);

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
  // With "Single sign-on makes accounts" on, a name no account linked gets an account of its own
  // (after the first account exists, which "Create your account" makes).
  const sso = ssoConfig();
  if (!event.locals.user) {
    const proxied = proxyUserOf(sso.proxy, event.request.headers, event.getClientAddress());
    event.locals.user = proxied ? userByProxyUser(db, proxied) : null;
    if (proxied && !event.locals.user && hasAccount(db) && ssoMakesAccounts(db, sso)) {
      event.locals.user = await makeSsoAccount(db, { proxyUser: proxied }, proxied, Date.now());
      // A new journal begins the step-by-step start.
      const step = firstStep(db, event.locals.user.id);
      if (step && event.request.method === 'GET') redirect(303, stepUrl(step));
    }
  }

  if (event.locals.user) {
    // Signed in with a one-time password: every page and every change, whichever way the account
    // signed in, leads to choosing a new password until one is set; signing out still works. Not
    // while password sign-in is off: no password could be used, so none is asked for.
    if (event.locals.user.mustChangePassword && passwordSignInOn(db, sso)) {
      if (pathname !== CHOOSE_PASSWORD && pathname !== '/logout') redirect(303, CHOOSE_PASSWORD);
      return resolve(event);
    }
    if (pathname === '/login' || pathname === '/welcome' || pathname === CHOOSE_PASSWORD)
      redirect(303, '/');
    return resolve(event);
  }
  // Everything except /health and the API needs the account. First run: create it; afterwards: sign
  // in, with the password or through single sign-on (/login/oidc and its callback).
  if (!hasAccount(db)) {
    if (pathname !== '/welcome') redirect(303, '/welcome');
  } else if (pathname !== '/login' && !pathname.startsWith('/login/oidc')) redirect(303, '/login');
  return resolve(event);
};
