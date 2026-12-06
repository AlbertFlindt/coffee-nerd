import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import {
  AccountError,
  addAccount,
  giveOneTimePassword,
  removeAccount,
  validTimeZone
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
import { localDate } from '#lib/domain/bean.ts';
import { dateTimeFormat } from '#lib/domain/intl.ts';
import { automaticBackups, automaticBackupsFolder } from '#lib/server/backups/automatic.ts';
import { listBackups, openBackup } from '#lib/server/backups/files.ts';
import { bodySizeLimit } from '#lib/server/body-size.ts';
import { getDb, restoreBackup } from '#lib/server/db/connection.ts';
import { BackupProblem } from '#lib/server/db/restore.ts';
import { user } from '#lib/server/db/schema.ts';
import { loadSettings } from '#lib/server/db/settings.ts';
import type { Actions, PageServerLoad } from './$types';

// Administration, under Settings: for the administrator only (403 for any other account). The accounts on
// the server (a one-time password, or removing one with its journal), "Add an account", the sign-in
// options when the server has single sign-on, "Download backup" (/settings/backup, checked there too) and
// "Restore a backup", and the automatic backups kept in backups/ beside the database (each to download or
// restore).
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
    restoreLimit: bodySizeLimit(),
    automatic: automaticSummary()
  };
};

/** "Sunday 6 December" for a day "2026-12-06". */
const dayLabel = (day: string) =>
  dateTimeFormat('en-GB', {
    timeZone: 'UTC',
    weekday: 'long',
    day: 'numeric',
    month: 'long'
  }).format(Date.parse(`${day}T12:00:00Z`));

/** "03:00" on the administrator's clock. */
const timeLabel = (at: number, timeZone: string) =>
  dateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(at);

/** "Monday 7 December at 03:00". */
const momentLabel = (at: number, timeZone: string) =>
  `${dateTimeFormat('en-GB', { timeZone, weekday: 'long', day: 'numeric', month: 'long' }).format(at)} at ${timeLabel(at, timeZone)}`;

/** "1.2 MB", "640 KB". */
function sizeLabel(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

type AutomaticSummary = {
  backups: { name: string; day: string; time: string; size: string; line: string }[];
  next: string | null;
  problem: string | null;
  note: string | null;
};

/**
 * Administration › Backup › Automatic backups: the kept ones, when the next runs, the last problem or
 * skipped run. Never throws: the page opens whatever the folder or a stored time zone holds.
 */
function automaticSummary(): AutomaticSummary {
  try {
    return describeAutomatic();
  } catch (problem) {
    console.error('Automatic backups could not be described', problem);
    return {
      backups: [],
      next: null,
      problem: 'The automatic backups could not be read; the server’s log says why.',
      note: null
    };
  }
}

function describeAutomatic(): AutomaticSummary {
  const now = Date.now();
  // A zone the administrator's settings hold that this runtime does not know reads as UTC
  // (administratorTimeZone); validated again here so no label can throw.
  const { nextAt, timeZone: stored, lastProblem, lastSkipped } = automaticBackups.status();
  const timeZone = validTimeZone(stored);
  let backups: ReturnType<typeof listBackups> = [];
  try {
    backups = listBackups(automaticBackupsFolder(), localDate(now, timeZone));
  } catch (problem) {
    console.error('Automatic backups could not be listed', problem);
  }
  return {
    backups: backups.map((file) => {
      const time = timeLabel(file.madeAt, timeZone);
      const size = sizeLabel(file.size);
      // A clock once set wrong: named for a later day, it is not counted among the 7.
      const line = `${time} · ${size}${file.future ? ' · dated after today, not counted' : ''}`;
      return { name: file.name, day: dayLabel(file.day), time, size, line };
    }),
    next: nextAt === null ? null : momentLabel(nextAt, timeZone),
    problem: lastProblem
      ? `The automatic backup on ${momentLabel(lastProblem.at, timeZone)} failed. ${lastProblem.message}`
      : null,
    note: lastSkipped
      ? `The automatic backup on ${momentLabel(lastSkipped, timeZone)} was skipped: another server process using this data folder was writing one.`
      : null
  };
}

/** Throws (403 at the moment of the swap) unless `adminId` is still an administrator. */
const stillAdministrator = (adminId: string) => (db: ReturnType<typeof getDb>) => {
  // Not removed while the file came in.
  const row = db.select({ isAdmin: user.isAdmin }).from(user).where(eq(user.id, adminId)).get();
  if (!row?.isAdmin) throw new BackupProblem('Only the administrator can restore a backup.', 403);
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
      restoreBackup(bytes, Date.now(), stillAdministrator(admin.id));
    } catch (failure) {
      if (failure instanceof BackupProblem)
        return fail(failure.status, { restoreError: failure.message });
      throw failure;
    }
    cookies.delete(SESSION_COOKIE, { path: '/' });
    redirect(303, '/login?restored');
  },

  // An automatic backup from Administration › Backup: the same checks, confirmation and swap as an
  // uploaded one; only a file in the backups folder with an automatic backup's name is read.
  restoreAutomatic: async ({ locals, request, cookies }) => {
    const admin = requireAdministrator(locals.user);
    const name = String((await request.formData()).get('name') ?? '');
    const opened = await openBackup(automaticBackupsFolder(), name);
    if (!opened)
      return fail(404, {
        restoreError: 'This backup is no longer on the server. Nothing was changed.'
      });
    let bytes: Uint8Array;
    try {
      bytes = await opened.file.readFile();
    } finally {
      await opened.file.close();
    }
    try {
      restoreBackup(bytes, Date.now(), stillAdministrator(admin.id));
    } catch (failure) {
      if (failure instanceof BackupProblem)
        return fail(failure.status, { restoreError: failure.message });
      throw failure;
    }
    cookies.delete(SESSION_COOKIE, { path: '/' });
    redirect(303, '/login?restored');
  }
};
