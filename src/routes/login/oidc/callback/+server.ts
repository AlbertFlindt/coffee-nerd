import { error, redirect } from '@sveltejs/kit';
import { makeSsoAccount } from '#lib/server/auth/account.ts';
import { finishOidc } from '#lib/server/auth/oidc.ts';
import { ssoMakesAccounts } from '#lib/server/auth/server-settings.ts';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '#lib/server/auth/session.ts';
import { publicOrigin, setOidcLink, userByOidc } from '#lib/server/auth/single-sign-on.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { firstStep, stepUrl } from '#lib/server/first-run.ts';
import type { RequestHandler } from './$types';

// Back from the provider: sign in the account that linked this identity (or one single sign-on makes),
// or link it to the signed-in account when Settings started it (docs/SPEC.md §3, `user`).
export const GET: RequestHandler = async ({ locals, cookies, request, url }) => {
  const { oidc } = ssoConfig();
  if (!oidc) error(404);
  const callbackUrl = new URL(url.pathname + url.search, publicOrigin(request, url));
  const finished = await finishOidc(oidc, cookies, request, callbackUrl);
  const db = getDb();
  const now = Date.now();

  // Nothing to finish here (used already, or not started in this browser): just go on.
  if (finished.outcome === 'not-started')
    redirect(303, locals.user ? '/' : '/login?problem=failed');

  if (finished.purpose === 'link') {
    if (!locals.user) redirect(303, '/login');
    if (finished.outcome === 'failed') redirect(303, '/settings?problem=link-failed');
    const holder = userByOidc(db, finished.identity);
    if (holder && holder.id !== locals.user.id) redirect(303, '/settings?problem=link-taken');
    setOidcLink(db, locals.user.id, finished.identity, now);
    redirect(303, '/settings');
  }

  if (finished.outcome === 'failed') redirect(303, '/login?problem=failed');
  // An identity nobody linked: an account of its own when single sign-on makes accounts (it then gets
  // the step-by-step start), otherwise the sign-in page says to link it first.
  let linked = userByOidc(db, finished.identity);
  const made = !linked && ssoMakesAccounts(db, ssoConfig());
  if (made)
    linked = await makeSsoAccount(db, { oidcSubject: finished.identity }, finished.name, now);
  if (!linked) redirect(303, '/login?problem=unlinked');
  cookies.set(SESSION_COOKIE, createSession(db, linked.id, now), sessionCookieOptions(request));
  const step = made ? firstStep(db, linked.id) : null;
  redirect(303, step ? stepUrl(step) : '/');
};
