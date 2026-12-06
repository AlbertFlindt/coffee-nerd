import { error, fail, redirect } from '@sveltejs/kit';
import { AccountError, changePassword } from '#lib/server/auth/account.ts';
import { SESSION_COOKIE } from '#lib/server/auth/session.ts';
import { clientAddress, passwordGuesses } from '#lib/server/auth/throttle.ts';
import { passwordSignInOn } from '#lib/server/auth/server-settings.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import { getDb } from '#lib/server/db/connection.ts';
import type { Actions, PageServerLoad } from './$types';

// Settings › Change password: the current password, then the new one twice. A wrong current password
// counts toward the sign-in limits of this account and this address, like a wrong sign-in. Changing it
// signs out the account's other devices and keeps this one.
// With password sign-in off there is no password to change: the page goes back to Settings and the
// server refuses the form.
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) error(401);
  if (!passwordSignInOn(getDb(), ssoConfig())) redirect(303, '/settings');
  return {};
};

export const actions: Actions = {
  default: async ({ locals, request, cookies, getClientAddress }) => {
    if (!locals.user) error(401);
    if (!passwordSignInOn(getDb(), ssoConfig()))
      return fail(403, { error: 'Password sign-in is off on this server.' });
    const form = await request.formData();
    try {
      const outcome = await changePassword(
        getDb(),
        passwordGuesses,
        locals.user.id,
        {
          current: String(form.get('current') ?? ''),
          password: String(form.get('password') ?? ''),
          repeat: String(form.get('repeat') ?? '')
        },
        {
          // This device's session stays; a request a sign-in proxy signed in has none.
          keep: cookies.get(SESSION_COOKIE) ?? null,
          address: clientAddress(getClientAddress)
        },
        Date.now()
      );
      if (outcome === 'throttled')
        return fail(429, { error: 'Too many tries. Wait a minute and try again.' });
      if (outcome === 'wrong') return fail(400, { error: 'That is not your current password.' });
      return { changed: true };
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { error: failure.message });
      throw failure;
    }
  }
};
