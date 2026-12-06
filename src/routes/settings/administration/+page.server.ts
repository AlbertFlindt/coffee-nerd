import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
  AccountError,
  addAccount,
  giveOneTimePassword,
  removeAccount
} from '#lib/server/auth/account.ts';
import { listAccounts, requireAdministrator } from '#lib/server/auth/administrator.ts';
import {
  hasSso,
  mayTurnPasswordsOff,
  passwordSignInOn,
  setPasswordSignIn,
  setSsoMakesAccounts,
  ssoMakesAccounts
} from '#lib/server/auth/server-settings.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
import { SESSION_COOKIE } from '#lib/server/auth/session.ts';
import { bodySizeLimit } from '#lib/server/body-size.ts';
import { getDb, restoreBackup } from '#lib/server/db/connection.ts';
import { BackupProblem } from '#lib/server/db/restore.ts';
import { user } from '#lib/server/db/schema.ts';
import { loadSettings } from '#lib/server/db/settings.ts';
import type { Actions, PageServerLoad } from './$types';

// Administration, under Settings: for the administrator only (403 for any other account). The accounts on
// the server (a one-time password, or removing one with its journal), "Add an account", the sign-in
// options when the server has single sign-on, "Download backup" (/settings/backup, checked there too) and
// "Restore a backup".
export const load: PageServerLoad = ({ locals }) => {
  const admin = requireAdministrator(locals.user);
  const db = getDb();
  const sso = ssoConfig();
  return {
    accounts: listAccounts(db).map(({ id, name, isAdmin, mustChangePassword, shots }) => ({
      id,
      name,
      isAdmin,
      waiting: mustChangePassword,
      shots,
      you: id === admin.id
    })),
    passwords: passwordSignInOn(db, sso),
    // Administration › Sign-in: only when there is single sign-on to choose instead of passwords.
    signIn: hasSso(sso)
      ? {
          mayTurnOff: mayTurnPasswordsOff(db, sso, admin.id),
          makesAccounts: ssoMakesAccounts(db, sso)
        }
      : null,
    // The largest backup the server takes, so the page can say so before sending a bigger one.
    restoreLimit: bodySizeLimit()
  };
};

/** "on" or "off" from a switch's form; anything else is refused. */
function onOff(form: FormData): boolean {
  const value = form.get('on');
  if (value !== 'on' && value !== 'off') error(400);
  return value === 'on';
}

const PASSWORDS_OFF = 'Password sign-in is off, so a password could not be used.';

export const actions: Actions = {
  // "Add an account": the answer carries the one-time password, shown this once and stored nowhere but
  // as its hash. The new account starts in the administrator's time zone (the same household). Not
  // while password sign-in is off: the one-time password could not be used.
  add: async ({ locals, request }) => {
    const admin = requireAdministrator(locals.user);
    const name = String((await request.formData()).get('name') ?? '');
    const db = getDb();
    if (!passwordSignInOn(db, ssoConfig())) return fail(403, { name, error: PASSWORDS_OFF });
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
    const db = getDb();
    if (!passwordSignInOn(db, ssoConfig())) return fail(403, { accountError: PASSWORDS_OFF });
    try {
      const given = await giveOneTimePassword(db, admin.id, account, Date.now());
      return { given };
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { accountError: failure.message });
      throw failure;
    }
  },

  // "Remove account and journal": the account and every row it owns, in one transaction. Never your own
  // account, never the last administrator (removeAccount refuses both).
  remove: async ({ locals, request }) => {
    const admin = requireAdministrator(locals.user);
    const account = String((await request.formData()).get('account') ?? '');
    try {
      return { removed: removeAccount(getDb(), admin.id, account) };
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { accountError: failure.message });
      throw failure;
    }
  },

  // Administration › Sign-in. Password sign-in goes off only while the administrator's own account
  // has single sign-on (setPasswordSignIn refuses otherwise).
  passwords: async ({ locals, request }) => {
    const admin = requireAdministrator(locals.user);
    const on = onOff(await request.formData());
    try {
      setPasswordSignIn(getDb(), ssoConfig(), admin.id, on, Date.now());
      return { signInError: null };
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { signInError: failure.message });
      throw failure;
    }
  },

  makesAccounts: async ({ locals, request }) => {
    requireAdministrator(locals.user);
    const on = onOff(await request.formData());
    try {
      setSsoMakesAccounts(getDb(), ssoConfig(), on, Date.now());
      return { signInError: null };
    } catch (failure) {
      if (failure instanceof AccountError) return fail(400, { signInError: failure.message });
      throw failure;
    }
  },

  // "Restore a backup": checked first, the current database kept beside it, then every device signed
  // out, this one too (the backup has no sign-ins); its own accounts and passwords apply.
  restore: async ({ locals, request, cookies }) => {
    const admin = requireAdministrator(locals.user);
    const file = (await request.formData()).get('backup');
    if (!(file instanceof File) || file.size === 0)
      return fail(400, { restoreError: 'Choose the file "Download backup" saved.' });
    const bytes = new Uint8Array(await file.arrayBuffer());
    try {
      restoreBackup(bytes, Date.now(), (db) => {
        // Still the administrator at the moment of the swap (not removed while the file came in).
        const row = db
          .select({ isAdmin: user.isAdmin })
          .from(user)
          .where(eq(user.id, admin.id))
          .get();
        if (!row?.isAdmin)
          throw new BackupProblem('Only the administrator can restore a backup.', 403);
      });
    } catch (failure) {
      if (failure instanceof BackupProblem)
        return fail(failure.status, { restoreError: failure.message });
      throw failure;
    }
    cookies.delete(SESSION_COOKIE, { path: '/' });
    redirect(303, '/login?restored');
  }
};
