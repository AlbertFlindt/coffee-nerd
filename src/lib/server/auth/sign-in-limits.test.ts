import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/client';
import { addAccount, attemptSignIn, createAccount } from './account';
import { addressKey, SignInThrottle } from './throttle';

// Sign-in limits per account name and per address (docs/SPEC.md §3, "Sign-in limits").
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-limits-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 11, 6, 9, 0);
const MINUTE = 60_000;
const HOME = '192.0.2.7';
const ELSEWHERE = '198.51.100.20';
let db: Db;
let throttle: SignInThrottle;
let counter = 0;
beforeEach(async () => {
  db = openDatabase(join(dir, `limits-${counter++}.db`));
  throttle = new SignInThrottle();
  await createAccount(db, { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'UTC' }, T0);
});

const attempt = (name: string, password: string, address = HOME, now = T0) =>
  attemptSignIn(db, throttle, { name, password, address }, now).then((a) => a.outcome);

async function wrong(name: string, times: number, address = HOME, now = T0) {
  for (let i = 0; i < times; i++)
    expect(await attempt(name, `guess-${i}`, address, now)).toBe('wrong');
}

describe('the limit per account name', () => {
  it('after 5 wrong passwords in 15 minutes, signing in to that name waits a minute', async () => {
    await wrong('Albert', 5);
    expect(await attempt('Albert', 'espresso-at-dawn')).toBe('throttled');
    // From another address too: it is the account's limit.
    expect(await attempt('Albert', 'espresso-at-dawn', ELSEWHERE)).toBe('throttled');
    expect(await attempt('Albert', 'espresso-at-dawn', HOME, T0 + MINUTE + 1)).toBe('signed_in');
  });

  it('does not slow down another account', async () => {
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    await wrong('Albert', 5);
    expect(await attempt('Bea', bea.oneTimePassword, ELSEWHERE)).toBe('signed_in');
  });

  it('is the same for a name no account has, so the answers never tell which names exist', async () => {
    const outcomes = async (name: string, address: string) => {
      const seen = [];
      for (let i = 0; i < 7; i++) seen.push(await attempt(name, `guess-${i}`, address));
      return seen;
    };
    const albert = await outcomes('Albert', HOME);
    expect(await outcomes('Nobody', ELSEWHERE)).toEqual(albert);
    expect(albert).toEqual(['wrong', 'wrong', 'wrong', 'wrong', 'wrong', 'throttled', 'throttled']);
  });

  it('counts a name however it is typed', async () => {
    await wrong('albert', 2);
    await wrong(' ALBERT ', 3);
    expect(await attempt('Albert', 'espresso-at-dawn')).toBe('throttled');
  });

  it('forgets failures after 15 minutes', async () => {
    await wrong('Albert', 5);
    expect(await attempt('Albert', 'espresso-at-dawn', HOME, T0 + 15 * MINUTE)).toBe('signed_in');
  });

  it('guesses sent all at once are limited like guesses sent one by one', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => attempt('Albert', 'wrong-guess', `203.0.113.${i}`))
    );
    expect(results.filter((r) => r === 'wrong')).toHaveLength(5);
    expect(results.filter((r) => r === 'throttled')).toHaveLength(5);
  });
});

describe('the limit per address', () => {
  it('after 20 wrong passwords from one address, whatever the names, that address waits', async () => {
    // 19 recorded directly (each real attempt costs a password check), then the 20th for real.
    for (let i = 0; i < 19; i++)
      throttle.recordFailure({ account: `name-${i % 5}`, address: addressKey(HOME) }, T0);
    await wrong('name-5', 1);
    expect(await attempt('Albert', 'espresso-at-dawn')).toBe('throttled');
    // Albert himself, elsewhere, is not slowed down.
    expect(await attempt('Albert', 'espresso-at-dawn', ELSEWHERE)).toBe('signed_in');
    expect(await attempt('Albert', 'espresso-at-dawn', HOME, T0 + MINUTE + 1)).toBe('signed_in');
  });

  it('counts an IPv4 address arriving as IPv6 as itself, and an IPv6 address by its first 64 bits', () => {
    expect(addressKey('::ffff:192.0.2.7')).toBe('192.0.2.7');
    expect(addressKey('192.0.2.7')).toBe('192.0.2.7');
    expect(addressKey('2001:db8:0:12:a:b:c:d')).toBe('2001:db8:0:12::/64');
    expect(addressKey('2001:DB8:0:12::1')).toBe('2001:db8:0:12::/64');
    expect(addressKey('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressKey('::1')).toBe('0:0:0:0::/64');
  });
});

describe('a right password', () => {
  it('does not count itself, and clears nothing else', async () => {
    await wrong('Albert', 4);
    for (let i = 0; i < 3; i++)
      expect(await attempt('Albert', 'espresso-at-dawn')).toBe('signed_in');
    // The four earlier failures stay until they are 15 minutes old: a fifth wrong one still waits.
    await wrong('Albert', 1);
    expect(await attempt('Albert', 'espresso-at-dawn')).toBe('throttled');
  });

  it('of another account does not clear the failures, so it cannot be used to guess forever', async () => {
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    await wrong('Albert', 4);
    expect(await attempt('Bea', bea.oneTimePassword)).toBe('signed_in');
    await wrong('Albert', 1);
    expect(await attempt('Albert', 'espresso-at-dawn')).toBe('throttled');
  });
});

describe('memory', () => {
  it('keeps at most 10,000 names and addresses each, and drops what has expired', () => {
    for (let i = 0; i < 25_000; i++)
      throttle.recordFailure(
        { account: `name-${i}`, address: `10.${i >> 16}.${(i >> 8) & 255}.${i & 255}` },
        T0
      );
    expect(throttle.keys).toBe(20_000);
    // The latest stay counted.
    for (let i = 0; i < 4; i++) throttle.recordFailure({ account: 'name-24999', address: 'x' }, T0);
    expect(throttle.retryAfter({ account: 'name-24999', address: 'y' }, T0)).toBeGreaterThan(0);
    throttle.retryAfter({ account: 'name-24999', address: 'x' }, T0 + 16 * MINUTE);
    throttle.recordFailure({ account: 'later', address: 'later' }, T0 + 16 * MINUTE);
    expect(throttle.keys).toBe(2);
  });

  it("cannot be used to push an account's failures out: a flood of other names leaves them counted", async () => {
    await wrong('Albert', 5);
    // Someone with many addresses sends wrong passwords for more names than are kept.
    for (let i = 0; i < 12_000; i++)
      throttle.recordFailure({ account: `flood-${i}`, address: `10.0.${i >> 8}.${i & 255}` }, T0);
    expect(await attempt('Albert', 'espresso-at-dawn', ELSEWHERE)).toBe('throttled');
    // Once 15 minutes old they go, like any other.
    expect(await attempt('Albert', 'espresso-at-dawn', ELSEWHERE, T0 + 15 * MINUTE)).toBe(
      'signed_in'
    );
  });
});
