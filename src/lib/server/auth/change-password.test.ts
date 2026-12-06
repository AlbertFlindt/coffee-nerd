import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/client';
import { session, user } from '../db/schema';
import {
  AccountError,
  addAccount,
  attemptSignIn,
  changePassword,
  createAccount,
  giveOneTimePassword,
  signIn
} from './account';
import { createSession, validateSession } from './session';
import { SignInThrottle } from './throttle';

// Changing your own password in Settings, and the administrator giving another account a one-time
// password (docs/SPEC.md §3, `user`).
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-change-password-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 11, 6, 9, 0);
let db: Db;
let albert: string;
const HOME = '192.0.2.7';
let throttle: SignInThrottle;
let counter = 0;
beforeEach(async () => {
  db = openDatabase(join(dir, `change-${counter++}.db`));
  throttle = new SignInThrottle();
  albert = await createAccount(
    db,
    { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'UTC' },
    T0
  );
});

async function refusal(run: () => Promise<unknown>): Promise<string | null> {
  try {
    await run();
    return null;
  } catch (thrown) {
    if (thrown instanceof AccountError) return thrown.message;
    throw thrown;
  }
}

const change = (
  input: { current: string; password: string; repeat?: string },
  keep: string | null,
  now = T0
) =>
  changePassword(
    db,
    throttle,
    albert,
    { current: input.current, password: input.password, repeat: input.repeat ?? input.password },
    { keep, address: HOME },
    now
  );

describe('changing your own password', () => {
  it('takes the current password, keeps this device signed in and signs out the others', async () => {
    const here = createSession(db, albert, T0);
    const phone = createSession(db, albert, T0);
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    const beaToken = createSession(db, bea.id, T0);

    expect(await change({ current: 'espresso-at-dawn', password: 'lungo-at-night' }, here)).toBe(
      'changed'
    );
    expect(await signIn(db, 'Albert', 'espresso-at-dawn')).toBeNull();
    expect(await signIn(db, 'Albert', 'lungo-at-night')).toMatchObject({ id: albert });
    expect(validateSession(db, here, T0)?.id).toBe(albert);
    expect(validateSession(db, phone, T0)).toBeNull();
    // Another account's devices are not touched.
    expect(validateSession(db, beaToken, T0)?.id).toBe(bea.id);
  });

  it('without a session of its own (a sign-in proxy), signs out every device', async () => {
    const phone = createSession(db, albert, T0);
    expect(await change({ current: 'espresso-at-dawn', password: 'lungo-at-night' }, null)).toBe(
      'changed'
    );
    expect(validateSession(db, phone, T0)).toBeNull();
  });

  it('refuses a wrong current password and changes nothing', async () => {
    const phone = createSession(db, albert, T0);
    expect(await change({ current: 'wrong-password', password: 'lungo-at-night' }, null)).toBe(
      'wrong'
    );
    expect(await signIn(db, 'Albert', 'espresso-at-dawn')).not.toBeNull();
    expect(validateSession(db, phone, T0)?.id).toBe(albert);
  });

  it("wrong current passwords count toward the account's sign-in limit, so it cannot be used to guess", async () => {
    for (let i = 0; i < 5; i++)
      expect(await change({ current: `guess-${i}-xx`, password: 'lungo-at-night' }, null)).toBe(
        'wrong'
      );
    // Even the right password waits now, and so does signing in to the account, from anywhere.
    expect(await change({ current: 'espresso-at-dawn', password: 'lungo-at-night' }, null)).toBe(
      'throttled'
    );
    expect(
      await attemptSignIn(
        db,
        throttle,
        { name: 'Albert', password: 'espresso-at-dawn', address: '198.51.100.20' },
        T0
      )
    ).toEqual({
      outcome: 'throttled'
    });
    expect(
      await change({ current: 'espresso-at-dawn', password: 'lungo-at-night' }, null, T0 + 61_000)
    ).toBe('changed');
  });

  it('refuses two different new passwords and a short one before looking at the current one', async () => {
    expect(
      await refusal(() =>
        change({ current: 'espresso-at-dawn', password: 'lungo-at-night', repeat: 'lungo' }, null)
      )
    ).toBe('The two new passwords are not the same.');
    expect(
      await refusal(() => change({ current: 'espresso-at-dawn', password: 'short' }, null))
    ).toBe('Use a password of at least 8 characters.');
    expect(throttle.retryAfter({ account: 'albert', address: HOME }, T0)).toBe(0);
    expect(await signIn(db, 'Albert', 'espresso-at-dawn')).not.toBeNull();
  });
});

describe('changing your own password, and the sign-in limit', () => {
  it('refuses a new password that is the current one', async () => {
    expect(
      await refusal(() =>
        change({ current: 'espresso-at-dawn', password: 'espresso-at-dawn' }, null)
      )
    ).toBe('Choose a new password other than your current one.');
    expect(throttle.retryAfter({ account: 'albert', address: HOME }, T0)).toBe(0);
  });

  it("does not clear another account's wrong passwords", async () => {
    for (let i = 0; i < 4; i++)
      await attemptSignIn(
        db,
        throttle,
        { name: 'Bea', password: `guess-${i}-xx`, address: HOME },
        T0
      );
    expect(await change({ current: 'espresso-at-dawn', password: 'lungo-at-night' }, null)).toBe(
      'changed'
    );
    expect(
      await attemptSignIn(db, throttle, { name: 'Bea', password: 'guess-4-xx', address: HOME }, T0)
    ).toEqual({
      outcome: 'wrong'
    });
    expect(
      await attemptSignIn(db, throttle, { name: 'Bea', password: 'guess-5-xx', address: HOME }, T0)
    ).toEqual({
      outcome: 'throttled'
    });
  });
});

describe('giving another account a one-time password', () => {
  it('replaces its password, makes it choose a new one and signs out all its devices', async () => {
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    db.update(user).set({ mustChangePassword: false }).where(eq(user.id, bea.id)).run();
    const beaPhone = createSession(db, bea.id, T0);
    const adminPhone = createSession(db, albert, T0);

    const given = await giveOneTimePassword(db, albert, bea.id, T0 + 1);
    expect(given.name).toBe('Bea');
    expect(given.oneTimePassword).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
    expect(given.oneTimePassword).not.toBe(bea.oneTimePassword);
    expect(await signIn(db, 'Bea', bea.oneTimePassword)).toBeNull();
    expect(await signIn(db, 'Bea', given.oneTimePassword)).toMatchObject({
      id: bea.id,
      mustChangePassword: true
    });
    expect(validateSession(db, beaPhone, T0)).toBeNull();
    expect(db.select().from(session).where(eq(session.userId, bea.id)).all()).toEqual([]);
    expect(validateSession(db, adminPhone, T0)?.id).toBe(albert);
  });

  it('is not for your own account, nor for an account that does not exist', async () => {
    expect(await refusal(() => giveOneTimePassword(db, albert, albert, T0))).toBe(
      'Change your own password in Settings, or with the reset script on the server.'
    );
    expect(await refusal(() => giveOneTimePassword(db, albert, 'nobody', T0))).toBe(
      'This account no longer exists.'
    );
    expect(await signIn(db, 'Albert', 'espresso-at-dawn')).not.toBeNull();
  });

  it('only the administrator can give one', async () => {
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    const before = db.select().from(user).where(eq(user.id, albert)).get()!.passwordHash;
    expect(await refusal(() => giveOneTimePassword(db, bea.id, albert, T0))).toBe(
      'Only the administrator can do this.'
    );
    expect(db.select().from(user).where(eq(user.id, albert)).get()!.passwordHash).toBe(before);
  });
});
