import { error, fail } from '@sveltejs/kit';
import { AccountError, changePassword } from '#lib/server/auth/account.ts';
import { SESSION_COOKIE } from '#lib/server/auth/session.ts';
import { clientAddress, passwordGuesses } from '#lib/server/auth/throttle.ts';
import { getDb } from '#lib/server/db/connection.ts';
import type { Actions, PageServerLoad } from './$types';

// Settings › Change password: the current password, then the new one twice. A wrong current password
// counts toward the sign-in limits of this account and this address, like a wrong sign-in. Changing it
// signs out the account's other devices and keeps this one.
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) error(401);
  return {};
};

export const actions: Actions = {
  default: async ({ locals, request, cookies, getClientAddress }) => {
    if (!locals.user) error(401);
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
