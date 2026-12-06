import { error, fail, redirect } from '@sveltejs/kit';
import { AccountError, chooseNewPassword } from '#lib/server/auth/account.ts';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '#lib/server/auth/session.ts';
import { passwordSignInOn } from '#lib/server/auth/server-settings.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { firstStep, stepUrl } from '#lib/server/first-run.ts';
import type { Actions, PageServerLoad } from './$types';

// "Choose a new password": after signing in with a one-time password, every page leads here until the
// account has a password of its own (the hook sends it here, and away once it is set). Setting it
// signs out the account's other devices; this one stays signed in.
// With password sign-in off no password could be used, so none is chosen: the page goes to Home and
// the server refuses the form (the hook sends nobody here then).
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) error(401);
  if (!passwordSignInOn(getDb(), ssoConfig())) redirect(303, '/');
  return { name: locals.user.name };
};

export const actions: Actions = {
  default: async ({ locals, request, cookies }) => {
    if (!locals.user) error(401);
    const db = getDb();
    if (!passwordSignInOn(db, ssoConfig()))
      return fail(403, { error: 'Password sign-in is off on this server.' });
    const form = await request.formData();
    const now = Date.now();
    try {
      await chooseNewPassword(
        db,
        locals.user.id,
        {
          password: String(form.get('password') ?? ''),
          repeat: String(form.get('repeat') ?? ''),
          timeZone: String(form.get('timeZone') ?? '') || undefined
        },
        now
      );
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { error: failure.message });
      throw failure;
    }
    // Every session of the account ended, this one too: a device that came with a session gets a new
    // one. A request a sign-in proxy signed in has none and needs none.
    if (cookies.get(SESSION_COOKIE))
      cookies.set(
        SESSION_COOKIE,
        createSession(db, locals.user.id, now),
        sessionCookieOptions(request)
      );
    // A new journal begins the step-by-step start; one that has everything opens Home.
    const step = firstStep(db, locals.user.id);
    redirect(303, step ? stepUrl(step) : '/');
  }
};
