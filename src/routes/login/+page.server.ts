import { fail, redirect } from '@sveltejs/kit';
import { attemptSignIn } from '#lib/server/auth/account.ts';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '#lib/server/auth/session.ts';
import { clientAddress, passwordGuesses as throttle } from '#lib/server/auth/throttle.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import type { Actions, PageServerLoad } from './$types';

// Single sign-on, when the server has it, is a second button; a sign-in through it that came back
// without signing in says why (docs/SPEC.md §3, `user`).
export const load: PageServerLoad = ({ url }) => {
  const name = ssoConfig().oidc?.name ?? null;
  return {
    oidcName: name,
    problem: name ? ssoProblem(name, url.searchParams.get('problem')) : null
  };
};

function ssoProblem(name: string, problem: string | null): string | null {
  switch (problem) {
    case 'unlinked':
      return `This ${name} account is not linked to the journal. Sign in with your password, then link it in Settings.`;
    case 'failed':
      return `Signing in with ${name} did not finish. Try again.`;
    case 'unreachable':
      return `${name.charAt(0).toUpperCase()}${name.slice(1)} could not be reached. Sign in with your password, or try again later.`;
    default:
      return null;
  }
}

export const actions: Actions = {
  default: async ({ request, cookies, getClientAddress }) => {
    const form = await request.formData();
    const name = String(form.get('name') ?? '');
    const now = Date.now();
    const db = getDb();
    const attempt = await attemptSignIn(
      db,
      throttle,
      {
        name,
        password: String(form.get('password') ?? ''),
        address: clientAddress(getClientAddress)
      },
      now
    );
    if (attempt.outcome === 'throttled')
      return fail(429, { name, error: 'Too many tries. Wait a minute and try again.' });
    if (attempt.outcome === 'wrong')
      return fail(400, { name, error: 'That name and password do not match.' });
    cookies.set(
      SESSION_COOKIE,
      createSession(db, attempt.user.id, now),
      sessionCookieOptions(request)
    );
    redirect(303, '/');
  }
};
