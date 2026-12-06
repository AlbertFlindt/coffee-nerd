import { error, fail, redirect } from '@sveltejs/kit';
import { AccountError, chooseNewPassword } from '#lib/server/auth/account.ts';
import { createSession, SESSION_COOKIE, sessionCookieOptions } from '#lib/server/auth/session.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { firstStep, stepUrl } from '#lib/server/first-run.ts';
import type { Actions, PageServerLoad } from './$types';

// "Choose a new password": after signing in with a one-time password, every page leads here until the
// account has a password of its own (the hook sends it here, and away once it is set). Setting it
// signs out the account's other devices; this one stays signed in.
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) error(401);
  return { name: locals.user.name };
};

export const actions: Actions = {
  default: async ({ locals, request, cookies }) => {
    if (!locals.user) error(401);
    const form = await request.formData();
    const db = getDb();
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
