import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { addAccount, chooseNewPassword, createAccount, signIn } from '#lib/server/auth/account.ts';
import { createSession, validateSession } from '#lib/server/auth/session.ts';
import { openDatabase } from '#lib/server/db/client.ts';

// Settings › Change password on a real database with two accounts: it changes only the signed-in
// account's password, and keeps the session of the device it was sent from.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-password-route-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = openDatabase(join(dir, 'password.db'));
vi.mock('#lib/server/db/connection.ts', () => ({ getDb: () => db }));

const page = await import('./+page.server');

const T0 = Date.UTC(2026, 11, 6, 9, 0);
const albert = await createAccount(
  db,
  { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'UTC' },
  T0
);
const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
await chooseNewPassword(db, bea.id, { password: 'lungo-at-night', repeat: 'lungo-at-night' }, T0);

function send(token: string, fields: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return page.actions.default({
    locals: { user: validateSession(db, token, T0) },
    request: new Request('http://localhost/settings/password', { method: 'POST', body }),
    cookies: { get: () => token },
    getClientAddress: () => '192.0.2.7'
  } as never);
}

describe('Change password', () => {
  it('a wrong current password is refused', async () => {
    const token = createSession(db, bea.id, T0);
    const result = (await send(token, {
      current: 'espresso-at-dawn',
      password: 'doppio-at-dusk',
      repeat: 'doppio-at-dusk'
    })) as { status: number; data: object };
    expect(result.status).toBe(400);
    expect(result.data).toEqual({ error: 'That is not your current password.' });
  });

  it('changes the signed-in account’s password only, and keeps this device signed in', async () => {
    const here = createSession(db, bea.id, T0);
    const there = createSession(db, bea.id, T0);
    const albertToken = createSession(db, albert, T0);
    expect(
      await send(here, {
        current: 'lungo-at-night',
        password: 'doppio-at-dusk',
        repeat: 'doppio-at-dusk'
      })
    ).toEqual({ changed: true });
    expect(await signIn(db, 'Bea', 'doppio-at-dusk')).not.toBeNull();
    expect(await signIn(db, 'Albert', 'espresso-at-dawn')).not.toBeNull();
    expect(validateSession(db, here, T0)?.id).toBe(bea.id);
    expect(validateSession(db, there, T0)).toBeNull();
    expect(validateSession(db, albertToken, T0)?.id).toBe(albert);
  });
});
