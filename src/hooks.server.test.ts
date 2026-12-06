import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isRedirect } from '@sveltejs/kit';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { addAccount, chooseNewPassword, createAccount } from '#lib/server/auth/account.ts';
import { createSession } from '#lib/server/auth/session.ts';
import { openDatabase } from '#lib/server/db/client.ts';

// The hook sends an account that signed in with a one-time password to "Choose a new password" from
// every page and change until it has chosen one; signing out still works.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-hooks-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = openDatabase(join(dir, 'hooks.db'));

vi.mock('#lib/server/db/connection.ts', () => ({ getDb: () => db }));
vi.mock('#lib/server/auth/sso-config.ts', () => ({
  ssoConfig: () => ({ oidc: null, proxy: null })
}));

const { handle } = await import('./hooks.server');

const T0 = Date.now();
await createAccount(db, { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'UTC' }, T0);
const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);

/** Where the hook sends this request: the redirect's location, or "resolved" when it lets it through. */
async function visit(token: string | null, path: string, method = 'GET'): Promise<string> {
  const url = new URL(`http://localhost${path}`);
  const request = new Request(url, {
    method,
    headers: method === 'GET' ? {} : { origin: url.origin, host: url.host }
  });
  const event = {
    url,
    request,
    locals: {},
    getClientAddress: () => '127.0.0.1',
    cookies: {
      get: (name: string) => (name === 'session' && token ? token : undefined),
      set: () => {},
      delete: () => {}
    }
  };
  try {
    const response = await handle({
      event: event as never,
      resolve: async () => new Response('resolved')
    });
    return await response.text();
  } catch (thrown) {
    if (isRedirect(thrown)) return thrown.location;
    throw thrown;
  }
}

describe('an account that must choose a new password', () => {
  it('is sent to "Choose a new password" from every page, change and endpoint', async () => {
    const token = createSession(db, bea.id, T0);
    for (const [path, method] of [
      ['/', 'GET'],
      ['/journal', 'GET'],
      ['/library/beans', 'GET'],
      ['/settings', 'GET'],
      ['/settings/administration', 'GET'],
      ['/login', 'GET'],
      ['/welcome', 'GET'],
      ['/offline', 'GET'],
      ['/queue', 'POST'],
      ['/shot/new', 'POST'],
      ['/settings/export-everything', 'POST'],
      ['/settings', 'POST']
    ] as const)
      expect(await visit(token, path, method), `${method} ${path}`).toBe('/choose-password');
    expect(await visit(token, '/choose-password')).toBe('resolved');
    expect(await visit(token, '/choose-password', 'POST')).toBe('resolved');
    expect(await visit(token, '/logout', 'POST')).toBe('resolved');
  });

  it('goes about as usual once it has chosen one, and no longer opens the page', async () => {
    const added = await addAccount(db, { name: 'Carl', timeZone: 'UTC' }, T0);
    await chooseNewPassword(
      db,
      added.id,
      { password: 'lungo-at-night', repeat: 'lungo-at-night' },
      T0
    );
    const token = createSession(db, added.id, T0);
    expect(await visit(token, '/')).toBe('resolved');
    expect(await visit(token, '/choose-password')).toBe('/');
  });

  it('signed out, the page leads to signing in', async () => {
    expect(await visit(null, '/choose-password')).toBe('/login');
  });
});
