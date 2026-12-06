import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createAccount } from '#lib/server/auth/account.ts';
import { createSession, validateSession } from '#lib/server/auth/session.ts';
import { openDatabase } from '#lib/server/db/client.ts';

// Administration and the Settings row to it, on a real database with a second account written into it.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-administration-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = openDatabase(join(dir, 'administration.db'));

vi.mock('#lib/server/db/connection.ts', () => ({ getDb: () => db }));
vi.mock('#lib/server/auth/sso-config.ts', () => ({
  ssoConfig: () => ({ oidc: null, proxy: null })
}));

const administration = await import('./+page.server');
const settings = await import('../+page.server');

const T0 = Date.UTC(2026, 11, 6, 9, 0);
const adminId = await createAccount(
  db,
  { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'UTC' },
  T0
);
db.$client
  .prepare(
    "insert into user (id, name, password_hash, created_at, updated_at) values ('second', 'Bea', 'x', ?, ?)"
  )
  .run(T0 + 1, T0 + 1);
db.$client
  .prepare(
    "insert into user_settings (user_id, time_zone, created_at, updated_at) values ('second', 'UTC', ?, ?)"
  )
  .run(T0 + 1, T0 + 1);
const signedIn = (id: string) => validateSession(db, createSession(db, id, T0), T0);

const openAdministration = (user: ReturnType<typeof signedIn>) =>
  administration.load({ locals: { user } } as never);
const openSettings = (user: ReturnType<typeof signedIn>) =>
  settings.load({
    locals: { user },
    url: new URL('http://localhost/settings'),
    request: new Request('http://localhost/settings'),
    getClientAddress: () => '127.0.0.1'
  } as never) as { administrator: boolean };

describe('Administration', () => {
  it('the administrator sees the row in Settings and the accounts on the page', () => {
    const admin = signedIn(adminId);
    expect(openSettings(admin).administrator).toBe(true);
    expect(openAdministration(admin)).toEqual({
      accounts: [
        { id: adminId, name: 'Albert', isAdmin: true, you: true },
        { id: 'second', name: 'Bea', isAdmin: false, you: false }
      ]
    });
  });

  it('another account sees no row in Settings and gets 403 on the page', () => {
    const other = signedIn('second');
    expect(openSettings(other).administrator).toBe(false);
    let status: number | null = null;
    try {
      openAdministration(other);
    } catch (thrown) {
      if (!isHttpError(thrown)) throw thrown;
      status = thrown.status;
    }
    expect(status).toBe(403);
  });
});
