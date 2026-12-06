import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { BlockList } from 'node:net';
import { join } from 'node:path';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createAccount } from '#lib/server/auth/account.ts';
import { createSession, validateSession } from '#lib/server/auth/session.ts';
import { openDatabase } from '#lib/server/db/client.ts';

// Administration and the Settings row to it, on a real database with a second account written into it.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-administration-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = openDatabase(join(dir, 'administration.db'));

vi.mock('#lib/server/db/connection.ts', () => ({ getDb: () => db }));
// The server's single sign-on, changed by the tests of Administration › Sign-in.
const sso = vi.hoisted(() => ({
  config: { oidc: null, proxy: null } as import('#lib/server/auth/single-sign-on.ts').SsoConfig
}));
vi.mock('#lib/server/auth/sso-config.ts', () => ({ ssoConfig: () => sso.config }));

const administration = await import('./+page.server');
const settings = await import('../+page.server');
const login = await import('../../login/+page.server');
const password = await import('../password/+page.server');
const choosePassword = await import('../../choose-password/+page.server');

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
        { id: adminId, name: 'Albert', isAdmin: true, waiting: false, shots: 0, you: true },
        { id: 'second', name: 'Bea', isAdmin: false, waiting: false, shots: 0, you: false }
      ],
      passwords: true,
      // No single sign-on: nothing to choose.
      signIn: null,
      // The largest backup the server takes: adapter-node's 512 KB, as BODY_SIZE_LIMIT is not set.
      restoreLimit: 512 * 1024,
      // automatic.test.ts tests these on a folder of its own.
      automatic: expect.objectContaining({ next: expect.stringMatching(/ at 03:00$/) })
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

/** The HTTP status an action or load throws (403, or a 303 redirect), or null. */
async function thrownStatus(run: () => unknown): Promise<number | null> {
  try {
    await run();
  } catch (thrown) {
    if (!isHttpError(thrown) && !isRedirect(thrown)) throw thrown;
    return thrown.status;
  }
  return null;
}

const post = (
  action: string,
  user: ReturnType<typeof signedIn>,
  fields: Record<string, string>
) => {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  const run = administration.actions[action as keyof typeof administration.actions]!;
  return run({
    locals: { user },
    request: new Request(`http://localhost/settings/administration?/${action}`, {
      method: 'POST',
      body
    })
  } as never);
};

describe('Remove account and journal', () => {
  it('the administrator removes another account; the list no longer has it', async () => {
    const dora = await addAccountFor('Dora');
    const result = (await post('remove', signedIn(adminId), { account: dora })) as object;
    expect(result).toEqual({ removed: { name: 'Dora' } });
    const page = openAdministration(signedIn(adminId)) as { accounts: { name: string }[] };
    expect(page.accounts.map((a) => a.name)).not.toContain('Dora');
  });

  it('never your own account', async () => {
    const result = (await post('remove', signedIn(adminId), { account: adminId })) as {
      status: number;
      data: object;
    };
    expect(result).toMatchObject({
      status: 400,
      data: { accountError: 'You cannot remove your own account.' }
    });
  });

  it('another account gets 403 and removes nothing', async () => {
    expect(await thrownStatus(() => post('remove', signedIn('second'), { account: adminId }))).toBe(
      403
    );
    expect(db.$client.prepare('select count(*) from user where id = ?').pluck().get(adminId)).toBe(
      1
    );
  });
});

async function addAccountFor(name: string): Promise<string> {
  const result = (await post('add', signedIn(adminId), { name })) as {
    added: { name: string };
  };
  expect(result.added.name).toBe(name);
  return db.$client.prepare('select id from user where name = ?').pluck().get(name) as string;
}

describe('Administration › Sign-in', () => {
  const PROXY = {
    oidc: null,
    proxy: { header: 'remote-user', trusted: new BlockList() }
  };
  const signInWith = (name: string, pass: string) => {
    const body = new FormData();
    body.set('name', name);
    body.set('password', pass);
    return login.actions.default({
      request: new Request('http://localhost/login', { method: 'POST', body }),
      cookies: { set: () => {} },
      getClientAddress: () => '192.0.2.9'
    } as never);
  };

  it('shows only with single sign-on, and password sign-in goes off only once the administrator has it', async () => {
    sso.config = PROXY;
    const page = openAdministration(signedIn(adminId)) as { signIn: object };
    expect(page.signIn).toEqual({ mayTurnOff: false, makesAccounts: false });
    expect(await post('passwords', signedIn(adminId), { on: 'off' })).toMatchObject({
      status: 400,
      data: {
        signInError:
          'Link single sign-on to your own account in Settings first, so you can still sign in.'
      }
    });
    db.$client.prepare("update user set proxy_user = 'albert' where id = ?").run(adminId);
    expect(await post('passwords', signedIn(adminId), { on: 'off' })).toEqual({
      signInError: null
    });
    expect((openAdministration(signedIn(adminId)) as { passwords: boolean }).passwords).toBe(false);
  });

  it('while off, the server refuses passwords: sign-in, Change password, new one-time passwords', async () => {
    expect(await signInWith('Albert', 'espresso-at-dawn')).toMatchObject({
      status: 403,
      data: { error: 'Password sign-in is off on this server.' }
    });
    const body = new FormData();
    body.set('current', 'espresso-at-dawn');
    body.set('password', 'a-new-password');
    body.set('repeat', 'a-new-password');
    expect(
      await password.actions.default({
        locals: { user: signedIn(adminId) },
        request: new Request('http://localhost/settings/password', { method: 'POST', body }),
        cookies: { get: () => undefined },
        getClientAddress: () => '192.0.2.9'
      } as never)
    ).toMatchObject({ status: 403 });
    // Choose a new password too: a password chosen now could not be used either.
    db.$client.prepare('update user set must_change_password = 1 where id = ?').run('second');
    const chosen = new FormData();
    chosen.set('password', 'bea-chooses-this');
    chosen.set('repeat', 'bea-chooses-this');
    expect(
      await choosePassword.actions.default({
        locals: { user: signedIn('second') },
        request: new Request('http://localhost/choose-password', { method: 'POST', body: chosen }),
        cookies: { get: () => undefined, set: () => {} }
      } as never)
    ).toMatchObject({ status: 403 });
    expect(
      db.$client.prepare('select must_change_password from user where id = ?').pluck().get('second')
    ).toBe(1);
    expect(
      await thrownStatus(async () =>
        choosePassword.load({ locals: { user: signedIn('second') } } as never)
      )
    ).toBe(303);
    db.$client.prepare('update user set must_change_password = 0 where id = ?').run('second');
    expect(await post('add', signedIn(adminId), { name: 'Eve' })).toMatchObject({ status: 403 });
    expect(await post('oneTimePassword', signedIn(adminId), { account: 'second' })).toMatchObject({
      status: 403
    });
  });

  it('counts as on when the server starts without single sign-on', async () => {
    sso.config = { oidc: null, proxy: null };
    expect(await thrownStatus(() => signInWith('Albert', 'espresso-at-dawn'))).toBe(303);
    sso.config = PROXY;
  });

  it('turns back on, and "Single sign-on makes accounts" switches; only for the administrator', async () => {
    expect(await thrownStatus(() => post('passwords', signedIn('second'), { on: 'on' }))).toBe(403);
    expect(await thrownStatus(() => post('makesAccounts', signedIn('second'), { on: 'on' }))).toBe(
      403
    );
    await post('passwords', signedIn(adminId), { on: 'on' });
    await post('makesAccounts', signedIn(adminId), { on: 'on' });
    expect(openAdministration(signedIn(adminId))).toMatchObject({
      passwords: true,
      signIn: { mayTurnOff: true, makesAccounts: true }
    });
    expect(
      await thrownStatus(() => post('makesAccounts', signedIn(adminId), { on: 'maybe' }))
    ).toBe(400);
    sso.config = { oidc: null, proxy: null };
  });
});
