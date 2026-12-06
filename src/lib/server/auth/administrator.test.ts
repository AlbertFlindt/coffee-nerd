import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from '../db/client';
import { seedReferenceSetup } from '../db/seed';
import { createAccount, signIn } from './account';
import { listAccounts, requireAdministrator } from './administrator';
import { hashPassword } from './password.js';
import { createSession, validateSession } from './session';
import { setOidcLink, setProxyLink, userByOidc, userByProxyUser } from './single-sign-on';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-admin-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 11, 6, 9, 0);
let db: Db;
let counter = 0;
beforeEach(() => {
  db = openDatabase(join(dir, `admin-${counter++}.db`));
});

const firstAccount = () =>
  createAccount(db, { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'UTC' }, T0);

/** A second account written straight into the database, with a known password and no step in between. */
async function secondAccount(): Promise<string> {
  const passwordHash = await hashPassword('ristretto-at-noon');
  db.$client
    .prepare(
      "insert into user (id, name, name_key, password_hash, created_at, updated_at) values ('second', 'Bea', 'bea', ?, ?, ?)"
    )
    .run(passwordHash, T0 + 1, T0 + 1);
  return 'second';
}

function statusOf(run: () => unknown): number | null {
  try {
    run();
    return null;
  } catch (thrown) {
    if (isHttpError(thrown)) return thrown.status;
    throw thrown;
  }
}

describe('the administrator', () => {
  it('the account made on "Create your account" is the administrator', async () => {
    const id = await firstAccount();
    expect(listAccounts(db)).toEqual([
      { id, name: 'Albert', isAdmin: true, mustChangePassword: false, shots: 0 }
    ]);
  });

  it('the seeded demo account is the administrator', () => {
    const { userId } = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
    expect(listAccounts(db)).toEqual([
      { id: userId, name: 'Demo', isAdmin: true, mustChangePassword: false, shots: 0 }
    ]);
  });

  it('every way of signing in says whether the account is the administrator', async () => {
    const adminId = await firstAccount();
    const otherId = await secondAccount();
    expect(await signIn(db, 'Albert', 'espresso-at-dawn')).toMatchObject({ isAdmin: true });
    expect(await signIn(db, 'Bea', 'ristretto-at-noon')).toMatchObject({ isAdmin: false });
    expect(validateSession(db, createSession(db, adminId, T0), T0)?.isAdmin).toBe(true);
    expect(validateSession(db, createSession(db, otherId, T0), T0)?.isAdmin).toBe(false);
    setOidcLink(db, adminId, 'https://id.example albert', T0);
    setOidcLink(db, otherId, 'https://id.example bea', T0);
    expect(userByOidc(db, 'https://id.example albert')?.isAdmin).toBe(true);
    expect(userByOidc(db, 'https://id.example bea')?.isAdmin).toBe(false);
    setProxyLink(db, otherId, 'bea', T0);
    expect(userByProxyUser(db, 'bea')?.isAdmin).toBe(false);
  });

  it('only the administrator passes the check: anyone else gets 403, no one signed in 401', async () => {
    const adminId = await firstAccount();
    const otherId = await secondAccount();
    const admin = validateSession(db, createSession(db, adminId, T0), T0);
    const other = validateSession(db, createSession(db, otherId, T0), T0);
    expect(requireAdministrator(admin)).toEqual(admin);
    expect(statusOf(() => requireAdministrator(other))).toBe(403);
    expect(statusOf(() => requireAdministrator(null))).toBe(401);
  });

  it('the account list holds every account, oldest first, and of their journals only how many shots', async () => {
    const adminId = await firstAccount();
    const otherId = await secondAccount();
    expect(listAccounts(db)).toEqual([
      { id: adminId, name: 'Albert', isAdmin: true, mustChangePassword: false, shots: 0 },
      { id: otherId, name: 'Bea', isAdmin: false, mustChangePassword: false, shots: 0 }
    ]);
  });
});
