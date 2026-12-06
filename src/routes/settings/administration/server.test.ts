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
    "insert into user (id, name, name_key, password_hash, created_at, updated_at) values ('second', 'Bea', 'bea', 'x', ?, ?)"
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
        { id: adminId, name: 'Albert', isAdmin: true, waiting: false, you: true },
        { id: 'second', name: 'Bea', isAdmin: false, waiting: false, you: false }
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

describe('Add an account', () => {
  const add = (user: ReturnType<typeof signedIn>, name: string) => {
    const body = new FormData();
    body.set('name', name);
    return administration.actions.add({
      locals: { user },
      request: new Request('http://localhost/settings/administration?/add', {
        method: 'POST',
        body
      })
    } as never);
  };

  it('the administrator adds an account and gets its one-time password once', async () => {
    const result = (await add(signedIn(adminId), 'Carl')) as {
      added: { name: string; oneTimePassword: string };
    };
    expect(result.added.name).toBe('Carl');
    expect(result.added.oneTimePassword).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
    const carl = db.$client
      .prepare('select is_admin, must_change_password, password_hash from user where name = ?')
      .get('Carl') as { is_admin: number; must_change_password: number; password_hash: string };
    expect(carl).toMatchObject({ is_admin: 0, must_change_password: 1 });
    expect(carl.password_hash).not.toContain(result.added.oneTimePassword);
    // The list shows it; the page itself never shows a one-time password again.
    const page = openAdministration(signedIn(adminId)) as { accounts: { name: string }[] };
    expect(page.accounts.map((a) => a.name)).toEqual(['Albert', 'Bea', 'Carl']);
    expect(JSON.stringify(page)).not.toContain(result.added.oneTimePassword);
  });

  it('a name already taken, ignoring case, is refused with the name kept in the field', async () => {
    const result = (await add(signedIn(adminId), 'carl')) as {
      status: number;
      data: { name: string; error: string };
    };
    expect(result.status).toBe(400);
    expect(result.data).toEqual({ name: 'carl', error: 'There is already an account named Carl.' });
  });

  it('another account gets 403 and adds nothing', async () => {
    let status: number | null = null;
    try {
      await add(signedIn('second'), 'Dora');
    } catch (thrown) {
      if (!isHttpError(thrown)) throw thrown;
      status = thrown.status;
    }
    expect(status).toBe(403);
    expect(db.$client.prepare("select count(*) as n from user where name = 'Dora'").get()).toEqual({
      n: 0
    });
  });
});

describe('Give a one-time password', () => {
  const give = (user: ReturnType<typeof signedIn>, account: string) => {
    const body = new FormData();
    body.set('account', account);
    return administration.actions.oneTimePassword({
      locals: { user },
      request: new Request('http://localhost/settings/administration?/oneTimePassword', {
        method: 'POST',
        body
      })
    } as never);
  };
  const sessionsOf = (id: string) =>
    (
      db.$client.prepare('select count(*) as n from session where user_id = ?').get(id) as {
        n: number;
      }
    ).n;

  it('the administrator gives Bea one: shown once, Bea must change it and is signed out', async () => {
    const beaToken = createSession(db, 'second', T0);
    const result = (await give(signedIn(adminId), 'second')) as {
      given: { name: string; oneTimePassword: string };
    };
    expect(result.given.name).toBe('Bea');
    expect(result.given.oneTimePassword).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
    expect(validateSession(db, beaToken, T0)).toBeNull();
    expect(sessionsOf('second')).toBe(0);
    const page = openAdministration(signedIn(adminId)) as {
      accounts: { name: string; waiting: boolean }[];
    };
    expect(page.accounts.find((a) => a.name === 'Bea')?.waiting).toBe(true);
    expect(JSON.stringify(page)).not.toContain(result.given.oneTimePassword);
  });

  it('not for the administrator’s own account', async () => {
    const admin = signedIn(adminId);
    const result = (await give(admin, adminId)) as { status: number; data: object };
    expect(result.status).toBe(400);
    expect(result.data).toEqual({
      accountError: 'Change your own password in Settings, or with the reset script on the server.'
    });
    expect(validateSession(db, createSession(db, adminId, T0), T0)?.id).toBe(adminId);
  });

  it('another account gets 403 and changes nothing', async () => {
    const before = db.$client.prepare('select password_hash from user where id = ?').get(adminId);
    let status: number | null = null;
    try {
      await give(signedIn('second'), adminId);
    } catch (thrown) {
      if (!isHttpError(thrown)) throw thrown;
      status = thrown.status;
    }
    expect(status).toBe(403);
    expect(db.$client.prepare('select password_hash from user where id = ?').get(adminId)).toEqual(
      before
    );
  });
});
