import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/client';
import { appState, session, tag, user, userSettings } from '../db/schema';
import { firstStep } from '../first-run';
import { BUILT_IN_TAGS } from '../db/built-in-tags';
import { eq } from 'drizzle-orm';
import { AccountError, addAccount, chooseNewPassword, createAccount, signIn } from './account';
import { createSession, validateSession } from './session';

// The administrator adds an account with a one-time password; the account replaces it after signing in.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-one-time-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 11, 6, 9, 0);
let db: Db;
let counter = 0;
beforeEach(async () => {
  db = openDatabase(join(dir, `one-time-${counter++}.db`));
  await createAccount(
    db,
    { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'Europe/Copenhagen' },
    T0
  );
});

const bea = () => addAccount(db, { name: ' Bea ', timeZone: 'Europe/Copenhagen' }, T0 + 1);

async function refusal(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (thrown) {
    if (thrown instanceof AccountError) return thrown.message;
    throw thrown;
  }
}

describe('adding an account', () => {
  it('makes an account that is not the administrator, must change its password and signs in with the one-time password', async () => {
    const added = await bea();
    expect(added.name).toBe('Bea');
    const row = db.select().from(user).where(eq(user.id, added.id)).get()!;
    expect(row).toMatchObject({ name: 'Bea', isAdmin: false, mustChangePassword: true });
    // Stored as a hash like any password, never as it is.
    expect(row.passwordHash).not.toContain(added.oneTimePassword);
    expect(await signIn(db, 'bea', added.oneTimePassword)).toEqual({
      id: added.id,
      name: 'Bea',
      isAdmin: false,
      mustChangePassword: true
    });
    expect(await signIn(db, 'Bea', 'espresso-at-dawn')).toBeNull();
  });

  it('starts an empty journal with everything first run sets up, so the step-by-step start follows', async () => {
    const { id } = await bea();
    expect(db.select().from(userSettings).where(eq(userSettings.userId, id)).get()).toMatchObject({
      timeZone: 'Europe/Copenhagen',
      defaultMachineId: null
    });
    expect(db.select().from(appState).where(eq(appState.userId, id)).get()).toMatchObject({
      currentBeanId: null,
      brewNextRecipeId: null
    });
    const tags = db.select().from(tag).where(eq(tag.ownerId, id)).all();
    expect(tags.map((t) => t.name).sort()).toEqual(BUILT_IN_TAGS.map((t) => t.name).sort());
    expect(firstStep(db, id)).toBe('machine');
  });

  it('refuses a name already taken, ignoring case and spaces, and an empty or overlong name', async () => {
    await bea();
    expect(await refusal(() => addAccount(db, { name: 'BEA', timeZone: 'UTC' }, T0))).toBe(
      'There is already an account named Bea.'
    );
    expect(await refusal(() => addAccount(db, { name: ' albert', timeZone: 'UTC' }, T0))).toBe(
      'There is already an account named Albert.'
    );
    expect(await refusal(() => addAccount(db, { name: '   ', timeZone: 'UTC' }, T0))).toBe(
      'Enter a name for the account.'
    );
    expect(await refusal(() => addAccount(db, { name: 'x'.repeat(61), timeZone: 'UTC' }, T0))).toBe(
      'Use a name of at most 60 characters.'
    );
    expect(db.select().from(user).all()).toHaveLength(2);
  });

  it('reads a name in NFC, so the same name typed with a combining accent is the same account', async () => {
    const added = await addAccount(db, { name: ' A\u030Ase ', timeZone: 'UTC' }, T0);
    expect(added.name).toBe('\u00C5se');
    expect(db.select().from(user).where(eq(user.id, added.id)).get()?.name).toBe('\u00C5se');
    expect(await refusal(() => addAccount(db, { name: '\u00E5SE', timeZone: 'UTC' }, T0))).toBe(
      'There is already an account named \u00C5se.'
    );
    expect(await signIn(db, 'a\u030Ase', added.oneTimePassword)).toMatchObject({ id: added.id });
  });

  it('the database itself refuses a second account with the same name ignoring case', async () => {
    const added = await bea();
    const row = db.select().from(user).where(eq(user.id, added.id)).get()!;
    expect(row.nameKey).toBe('bea');
    expect(() =>
      db
        .insert(user)
        .values({ ...row, id: 'another', name: 'BEA', nameKey: 'bea' })
        .run()
    ).toThrow(/UNIQUE/);
  });

  it('gives every account its own one-time password', async () => {
    const one = await bea();
    const two = await addAccount(db, { name: 'Carl', timeZone: 'UTC' }, T0);
    expect(one.oneTimePassword).not.toBe(two.oneTimePassword);
  });
});

describe('choosing a new password', () => {
  it('replaces the one-time password, clears the flag and signs out every session of that account only', async () => {
    const added = await bea();
    const albert = (await signIn(db, 'Albert', 'espresso-at-dawn'))!;
    const albertToken = createSession(db, albert.id, T0);
    const phone = createSession(db, added.id, T0);
    const laptop = createSession(db, added.id, T0);
    expect(validateSession(db, phone, T0)?.mustChangePassword).toBe(true);

    await chooseNewPassword(
      db,
      added.id,
      { password: 'lungo-at-night', repeat: 'lungo-at-night', timeZone: 'America/New_York' },
      T0 + 2
    );
    expect(await signIn(db, 'Bea', added.oneTimePassword)).toBeNull();
    expect(await signIn(db, 'Bea', 'lungo-at-night')).toMatchObject({ mustChangePassword: false });
    expect(validateSession(db, phone, T0)).toBeNull();
    expect(validateSession(db, laptop, T0)).toBeNull();
    expect(validateSession(db, albertToken, T0)?.id).toBe(albert.id);
    expect(db.select().from(session).where(eq(session.userId, added.id)).all()).toEqual([]);
    // Its own browser's time zone replaces the administrator's.
    expect(
      db.select().from(userSettings).where(eq(userSettings.userId, added.id)).get()?.timeZone
    ).toBe('America/New_York');
  });

  it('keeps the time zone when the browser sends none', async () => {
    const added = await bea();
    await chooseNewPassword(
      db,
      added.id,
      { password: 'lungo-at-night', repeat: 'lungo-at-night' },
      T0
    );
    expect(
      db.select().from(userSettings).where(eq(userSettings.userId, added.id)).get()?.timeZone
    ).toBe('Europe/Copenhagen');
  });

  it('refuses two different passwords, a short one and the one-time password itself, and changes nothing', async () => {
    const added = await bea();
    const choose =
      (password: string, repeat = password) =>
      () =>
        chooseNewPassword(db, added.id, { password, repeat }, T0);
    expect(await refusal(choose('lungo-at-night', 'lungo-at-noon'))).toBe(
      'The two passwords are not the same.'
    );
    expect(await refusal(choose('short'))).toBe('Use a password of at least 8 characters.');
    expect(await refusal(choose(added.oneTimePassword))).toBe(
      'Choose a password other than the one-time password.'
    );
    expect(await signIn(db, 'Bea', added.oneTimePassword)).toMatchObject({
      mustChangePassword: true
    });
  });

  it('refuses an account that does not have to change its password', async () => {
    const albert = (await signIn(db, 'Albert', 'espresso-at-dawn'))!;
    const token = createSession(db, albert.id, T0);
    expect(
      await refusal(() =>
        chooseNewPassword(
          db,
          albert.id,
          { password: 'lungo-at-night', repeat: 'lungo-at-night' },
          T0
        )
      )
    ).toBe('This account already has its own password.');
    expect(await signIn(db, 'Albert', 'espresso-at-dawn')).not.toBeNull();
    expect(validateSession(db, token, T0)?.id).toBe(albert.id);
  });
});
