import { fail } from '@sveltejs/kit';
import { AccountError, addAccount, giveOneTimePassword } from '#lib/server/auth/account.ts';
import { listAccounts, requireAdministrator } from '#lib/server/auth/administrator.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { loadSettings } from '#lib/server/db/settings.ts';
import type { Actions, PageServerLoad } from './$types';

// Administration, under Settings: for the administrator only (403 for any other account). The accounts on
// the server, "Add an account" and "Download backup" (/settings/backup, checked there too); sign-in
// options come here as well.
export const load: PageServerLoad = ({ locals }) => {
  const admin = requireAdministrator(locals.user);
  return {
    accounts: listAccounts(getDb()).map(({ id, name, isAdmin, mustChangePassword }) => ({
      id,
      name,
      isAdmin,
      waiting: mustChangePassword,
      you: id === admin.id
    }))
  };
};

export const actions: Actions = {
  // "Add an account": the answer carries the one-time password, shown this once and stored nowhere but
  // as its hash. The new account starts in the administrator's time zone (the same household).
  add: async ({ locals, request }) => {
    const admin = requireAdministrator(locals.user);
    const name = String((await request.formData()).get('name') ?? '');
    const db = getDb();
    try {
      const added = await addAccount(
        db,
        { name, timeZone: loadSettings(db, admin.id).timeZone },
        Date.now()
      );
      return { added: { name: added.name, oneTimePassword: added.oneTimePassword } };
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { name, error: failure.message });
      throw failure;
    }
  },

  // "Give a one-time password" to another account (a forgotten password): its password is replaced, it
  // chooses a new one at its next sign-in, and its devices are signed out. Shown once, like a new
  // account's. Never your own account (giveOneTimePassword refuses it): Settings or the reset script.
  oneTimePassword: async ({ locals, request }) => {
    const admin = requireAdministrator(locals.user);
    const account = String((await request.formData()).get('account') ?? '');
    try {
      const given = await giveOneTimePassword(getDb(), admin.id, account, Date.now());
      return { given };
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { accountError: failure.message });
      throw failure;
    }
  }
};
