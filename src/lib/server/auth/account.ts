// Accounts: the first one is created on first run with a name and a password, and is the administrator;
// the administrator adds more, each with a one-time password the account replaces after signing in with
// it (docs/SPEC.md §3, `user`). Every account starts as an empty, private journal with the built-in
// flavor tags and nothing else.
import { randomBytes } from 'node:crypto';
import { and, count, eq, inArray, ne, sql } from 'drizzle-orm';
import { insertBuiltInTags } from '../db/built-in-tags';
import type { Db, Queryable } from '../db/client';
import { newId } from '../db/ids';
import {
  apiToken,
  appState,
  bean,
  gear,
  methodSetup,
  prepStep,
  recipe,
  routine,
  session,
  shot,
  shotTag,
  tag,
  tagMerged,
  tagPairKept,
  user,
  userSettings
} from '../db/schema';
import { accountName, accountNameKey } from './account-name.js';
import { hashPassword, needsRehash, verifyPassword } from './password.js';
import { oneTimePassword } from './one-time-password';
import { signOutEverywhere, signOutOtherDevices, type SignedInUser } from './session';
import type { SignInThrottle } from './throttle';

export const MIN_PASSWORD_LENGTH = 8;
/** Names fit on one row of the account list and the sign-in page. */
export const MAX_NAME_LENGTH = 60;

/** The account could not be created; the message can be shown as it is. */
export class AccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AccountError';
  }
}

export function hasAccount(db: Db): boolean {
  return (db.select({ n: count() }).from(user).get()?.n ?? 0) > 0;
}

/**
 * Creates the account on first run. Throws AccountError for missing input or a second account.
 * `fill` runs in the same transaction (moving a journal in), so if it throws, no account is made.
 */
export async function createAccount(
  db: Db,
  input: { name: string; password: string; timeZone: string },
  now: number,
  fill?: (tx: Queryable, userId: string) => void
): Promise<string> {
  const name = accountName(input.name);
  if (!name) throw new AccountError('Enter your name.');
  if (input.password.length < MIN_PASSWORD_LENGTH)
    throw new AccountError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  const passwordHash = await hashPassword(input.password);

  return db.transaction((tx) => {
    if ((tx.select({ n: count() }).from(user).get()?.n ?? 0) > 0)
      throw new AccountError('This installation already has an account.');
    const userId = insertAccount(
      tx,
      { name, passwordHash, isAdmin: true, mustChangePassword: false, timeZone: input.timeZone },
      now
    );
    fill?.(tx, userId);
    return userId;
  });
}

/**
 * The rows every new account starts with, the same for the first one and for one the administrator
 * adds: the account, its settings (My setup empty, so the step-by-step start follows), its app state
 * and the built-in flavor tags. Nothing else: a new journal is empty.
 */
function insertAccount(
  tx: Queryable,
  account: {
    name: string;
    passwordHash: string;
    isAdmin: boolean;
    mustChangePassword: boolean;
    timeZone: string;
  },
  now: number
): string {
  const userId = newId(now);
  const stamps = { createdAt: now, updatedAt: now };
  const { name, passwordHash, isAdmin, mustChangePassword } = account;
  tx.insert(user)
    .values({
      id: userId,
      name,
      nameKey: accountNameKey(name),
      passwordHash,
      isAdmin,
      mustChangePassword,
      ...stamps
    })
    .run();
  tx.insert(userSettings)
    .values({ userId, timeZone: validTimeZone(account.timeZone), ...stamps })
    .run();
  tx.insert(appState)
    .values({ userId, ...stamps })
    .run();
  insertBuiltInTags(tx, userId, now);
  return userId;
}

/**
 * The account whose name is this one, ignoring case, surrounding spaces and how an accent is typed
 * (account-name.js): the one lookup by name, for adding an account and signing in.
 */
export function accountNamed(db: Queryable, name: string) {
  return db
    .select()
    .from(user)
    .where(eq(user.nameKey, accountNameKey(name)))
    .get();
}

export type AddedAccount = { id: string; name: string; oneTimePassword: string };

/**
 * The administrator adds an account: a name, unique ignoring case, and a one-time password generated
 * here, returned once and stored only as its hash. The account must choose its own password after
 * signing in with it. It starts in `timeZone` (the administrator's) until its own browser says otherwise.
 */
export async function addAccount(
  db: Db,
  input: { name: string; timeZone: string },
  now: number
): Promise<AddedAccount> {
  const name = accountName(input.name);
  if (!name) throw new AccountError('Enter a name for the account.');
  if (name.length > MAX_NAME_LENGTH)
    throw new AccountError(`Use a name of at most ${MAX_NAME_LENGTH} characters.`);
  const password = oneTimePassword();
  const passwordHash = await hashPassword(password);
  return db.transaction((tx) => {
    const taken = accountNamed(tx, name);
    if (taken) throw new AccountError(`There is already an account named ${taken.name}.`);
    const id = insertAccount(
      tx,
      { name, passwordHash, isAdmin: false, mustChangePassword: true, timeZone: input.timeZone },
      now
    );
    return { id, name, oneTimePassword: password };
  });
}

/**
 * "Choose a new password" after signing in with a one-time password: the new one (typed twice, at least
 * 8 characters, not the one-time password itself) replaces it, the account no longer has to change it,
 * and every session of the account ends; the caller signs this device in again. A time zone from the
 * person's own browser replaces the one the account was added with.
 */
export async function chooseNewPassword(
  db: Db,
  userId: string,
  input: { password: string; repeat: string; timeZone?: string },
  now: number
): Promise<void> {
  if (input.password !== input.repeat)
    throw new AccountError('The two passwords are not the same.');
  if (input.password.length < MIN_PASSWORD_LENGTH)
    throw new AccountError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  const row = db.select().from(user).where(eq(user.id, userId)).get();
  if (!row) throw new AccountError('This account no longer exists.');
  // Only after a one-time password: changing a known password asks for the current one (Settings).
  if (!row.mustChangePassword) throw new AccountError('This account already has its own password.');
  if (await verifyPassword(input.password, row.passwordHash))
    throw new AccountError('Choose a password other than the one-time password.');
  const passwordHash = await hashPassword(input.password);
  db.transaction((tx) => {
    tx.update(user)
      .set({ passwordHash, mustChangePassword: false, updatedAt: now })
      .where(eq(user.id, userId))
      .run();
    if (input.timeZone)
      tx.update(userSettings)
        .set({ timeZone: validTimeZone(input.timeZone), updatedAt: now })
        .where(eq(userSettings.userId, userId))
        .run();
    signOutEverywhere(tx, userId);
  });
}

export type PasswordChange = 'changed' | 'wrong' | 'throttled';

/**
 * Settings › Change password: the current password, then the new one twice (at least 8 characters).
 * The new one is checked first (and must differ from the current one), which reveals nothing; the
 * current one goes through the sign-in limits like a sign-in to this account from `address`, counted
 * as a failure before it is checked, so a session cannot be used to guess it any faster than the
 * sign-in page allows. Changed, it ends every other session of the account and keeps this device's
 * (`keep`, its cookie token; null for a request a sign-in proxy signed in, which has none).
 */
export async function changePassword(
  db: Db,
  throttle: SignInThrottle,
  userId: string,
  input: { current: string; password: string; repeat: string },
  from: { keep: string | null; address: string },
  now: number
): Promise<PasswordChange> {
  if (input.password !== input.repeat)
    throw new AccountError('The two new passwords are not the same.');
  if (input.password.length < MIN_PASSWORD_LENGTH)
    throw new AccountError(`Use a password of at least ${MIN_PASSWORD_LENGTH} characters.`);
  // Typed side by side, so saying so reveals nothing about the current password.
  if (input.password === input.current)
    throw new AccountError('Choose a new password other than your current one.');
  const row = db.select().from(user).where(eq(user.id, userId)).get();
  if (!row) throw new AccountError('This account no longer exists.');
  const attempt = { account: row.nameKey, address: from.address, exists: true };
  if (throttle.retryAfter(attempt, now) > 0) return 'throttled';
  throttle.recordFailure(attempt, now);
  if (!(await verifyPassword(input.current, row.passwordHash))) return 'wrong';
  throttle.withdraw(attempt, now);
  const passwordHash = await hashPassword(input.password);
  db.transaction((tx) => {
    tx.update(user).set({ passwordHash, updatedAt: now }).where(eq(user.id, userId)).run();
    signOutOtherDevices(tx, userId, from.keep);
  });
  return 'changed';
}

/**
 * Administration: the administrator gives another account a new one-time password, for a forgotten
 * password. Its old password stops working, it must choose a new one at its next sign-in, and every
 * device of it is signed out. The password is returned once, like a new account's. Never for your own
 * account: you change yours in Settings, or with the reset script when you have forgotten it.
 */
export async function giveOneTimePassword(
  db: Db,
  adminId: string,
  accountId: string,
  now: number
): Promise<{ name: string; oneTimePassword: string }> {
  const admin = db.select().from(user).where(eq(user.id, adminId)).get();
  if (!admin?.isAdmin) throw new AccountError('Only the administrator can do this.');
  if (accountId === adminId)
    throw new AccountError(
      'Change your own password in Settings, or with the reset script on the server.'
    );
  const password = oneTimePassword();
  const passwordHash = await hashPassword(password);
  return db.transaction((tx) => {
    const row = tx.select().from(user).where(eq(user.id, accountId)).get();
    if (!row) throw new AccountError('This account no longer exists.');
    tx.update(user)
      .set({ passwordHash, mustChangePassword: true, updatedAt: now })
      .where(eq(user.id, accountId))
      .run();
    signOutEverywhere(tx, accountId);
    return { name: row.name, oneTimePassword: password };
  });
}

/**
 * A name made from what single sign-on says, made unique: "Bea", then "Bea 2", "Bea 3" … Whoever
 * controls the provider's `preferred_username` (or the proxy's header) chooses it, so it is folded
 * (NFKC: fullwidth "Ｂｅａ" is "Bea") and stripped of control and invisible format characters (a
 * zero-width space, a right-to-left override), so that it can never pass for an existing name in
 * Administration. Letters of other scripts that merely look alike (Cyrillic "Веа") are a different
 * name and stay; Administration's list shows every account, so a look-alike is a second row there.
 */
function unusedName(tx: Queryable, wanted: string): string {
  const base =
    accountName(
      wanted
        .normalize('NFKC')
        .replace(/\s+/g, ' ')
        .replace(/[\p{Cc}\p{Cf}]/gu, '')
    )
      .slice(0, MAX_NAME_LENGTH - 4)
      .trim() || 'Account';
  if (!accountNamed(tx, base)) return base;
  for (let n = 2; ; n++) {
    const name = `${base} ${n}`;
    if (!accountNamed(tx, name)) return name;
  }
}

/** The administrator's time zone, which an account made by single sign-on starts in (as one added). */
function administratorTimeZone(tx: Queryable): string {
  const row = tx
    .select({ timeZone: userSettings.timeZone })
    .from(userSettings)
    .innerJoin(user, eq(user.id, userSettings.userId))
    .where(eq(user.isAdmin, true))
    .orderBy(user.createdAt, user.id)
    .get();
  return row?.timeZone ?? 'UTC';
}

/**
 * "Single sign-on makes accounts": an account for an identity (an OpenID Connect identity or a proxy
 * name) that no account linked, linked to it at once. Its name is the one single sign-on gives, made
 * unique; it is not the administrator. Its password is a random one nobody is told, stored as a hash
 * like any other (`password_hash` stays not null, and nothing else needs to know): it signs in through
 * single sign-on, and the administrator can give it a one-time password should it want one. Should two
 * requests make it at once, the second finds the first's.
 */
export async function makeSsoAccount(
  db: Db,
  link: { oidcSubject: string } | { proxyUser: string },
  wantedName: string,
  now: number
): Promise<SignedInUser> {
  const passwordHash = await hashPassword(randomBytes(32).toString('base64url'));
  const linkedTo = (tx: Queryable) =>
    tx
      .select()
      .from(user)
      .where(
        'oidcSubject' in link
          ? eq(user.oidcSubject, link.oidcSubject)
          : eq(user.proxyUser, link.proxyUser)
      )
      .get();
  const asSignedIn = (row: typeof user.$inferSelect): SignedInUser => ({
    id: row.id,
    name: row.name,
    isAdmin: row.isAdmin,
    mustChangePassword: row.mustChangePassword
  });
  return db.transaction((tx) => {
    const existing = linkedTo(tx);
    if (existing) return asSignedIn(existing);
    const id = insertAccount(
      tx,
      {
        name: unusedName(tx, wantedName),
        passwordHash,
        isAdmin: false,
        mustChangePassword: false,
        timeZone: administratorTimeZone(tx)
      },
      now
    );
    tx.update(user).set(link).where(eq(user.id, id)).run();
    return asSignedIn(linkedTo(tx)!);
  });
}

export type RemovedAccount = { name: string };

/**
 * Administration › "Remove account and journal": deletes the account and every row it owns (shots,
 * recipes, beans, gear, routines, prep steps, tags, settings, app state, sign-ins) in one transaction.
 * Never your own account, and never the last administrator. Other accounts' rows are never touched:
 * every delete is scoped to this account's id.
 */
export function removeAccount(db: Db, adminId: string, accountId: string): RemovedAccount {
  return db.transaction((tx) => {
    const admin = tx.select().from(user).where(eq(user.id, adminId)).get();
    if (!admin?.isAdmin) throw new AccountError('Only the administrator can do this.');
    if (accountId === adminId) throw new AccountError('You cannot remove your own account.');
    const row = tx.select().from(user).where(eq(user.id, accountId)).get();
    if (!row) throw new AccountError('This account no longer exists.');
    if (row.isAdmin) {
      const others = tx
        .select({ n: count() })
        .from(user)
        .where(and(eq(user.isAdmin, true), ne(user.id, accountId)))
        .get()!.n;
      if (others === 0) throw new AccountError('The last administrator cannot be removed.');
    }
    // Its rows point at each other (a shot at its recipe, My setup at gear, a rebuy at its bean), so the
    // foreign keys are checked at the end of the transaction, when all of them are gone.
    tx.run(sql`pragma defer_foreign_keys = on`);
    const shotsOf = tx.select({ id: shot.id }).from(shot).where(eq(shot.ownerId, accountId));
    const tagsOf = tx.select({ id: tag.id }).from(tag).where(eq(tag.ownerId, accountId));
    tx.delete(shotTag).where(inArray(shotTag.shotId, shotsOf)).run();
    tx.delete(shotTag).where(inArray(shotTag.tagId, tagsOf)).run();
    tx.delete(shot).where(eq(shot.ownerId, accountId)).run();
    tx.delete(recipe).where(eq(recipe.ownerId, accountId)).run();
    tx.delete(tagPairKept).where(eq(tagPairKept.ownerId, accountId)).run();
    tx.delete(tagMerged).where(eq(tagMerged.ownerId, accountId)).run();
    tx.delete(tag).where(eq(tag.ownerId, accountId)).run();
    tx.delete(appState).where(eq(appState.userId, accountId)).run();
    tx.delete(userSettings).where(eq(userSettings.userId, accountId)).run();
    tx.delete(methodSetup).where(eq(methodSetup.userId, accountId)).run();
    tx.delete(bean).where(eq(bean.ownerId, accountId)).run();
    tx.delete(routine).where(eq(routine.ownerId, accountId)).run();
    tx.delete(prepStep).where(eq(prepStep.ownerId, accountId)).run();
    tx.delete(gear).where(eq(gear.ownerId, accountId)).run();
    tx.delete(session).where(eq(session.userId, accountId)).run();
    tx.delete(apiToken).where(eq(apiToken.userId, accountId)).run();
    tx.delete(user).where(eq(user.id, accountId)).run();
    return { name: row.name };
  });
}

/** Checked against when no name matches, so a wrong name takes as long as a wrong password. */
const unmatchedHash = hashPassword(randomBytes(16).toString('hex'));

/**
 * The account for this name (ignoring case and surrounding spaces) and password, or null. Always runs
 * exactly one password check, so the answer time does not reveal whether the name exists.
 */
export async function signIn(db: Db, name: string, password: string): Promise<SignedInUser | null> {
  const row = accountNamed(db, name);
  const matches = await verifyPassword(password, row?.passwordHash ?? (await unmatchedHash));
  if (!row || !matches) return null;
  if (needsRehash(row.passwordHash)) {
    const passwordHash = await hashPassword(password);
    db.update(user).set({ passwordHash }).where(eq(user.id, row.id)).run();
  }
  return {
    id: row.id,
    name: row.name,
    isAdmin: row.isAdmin,
    mustChangePassword: row.mustChangePassword
  };
}

export type SignInAttempt =
  { outcome: 'signed_in'; user: SignedInUser } | { outcome: 'wrong' } | { outcome: 'throttled' };

/**
 * One sign-in attempt through the sign-in limits, for the name typed (whether or not it exists) and
 * from the request's address. The attempt counts as a failure before the password is checked, so many
 * guesses sent at once are limited just like guesses sent one after another.
 */
export async function attemptSignIn(
  db: Db,
  throttle: SignInThrottle,
  input: { name: string; password: string; address: string },
  now: number
): Promise<SignInAttempt> {
  const attempt = {
    account: accountNameKey(input.name),
    address: input.address,
    // Looked up for every name, so a name no account has takes no less time.
    exists: accountNamed(db, input.name) !== undefined
  };
  if (throttle.retryAfter(attempt, now) > 0) return { outcome: 'throttled' };
  throttle.recordFailure(attempt, now);
  const signedIn = await signIn(db, input.name, input.password);
  if (!signedIn) return { outcome: 'wrong' };
  // Only this attempt is taken back: other failures, perhaps someone else's guesses, stay.
  throttle.withdraw(attempt, now);
  return { outcome: 'signed_in', user: signedIn };
}

/** An IANA time zone the runtime knows, or UTC (docs/SPEC.md §1.8). */
export function validTimeZone(timeZone: string): string {
  try {
    new Intl.DateTimeFormat('en', { timeZone });
    return timeZone;
  } catch {
    return 'UTC';
  }
}
