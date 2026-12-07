import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { openDatabase } from '../db/client';
import { eq } from 'drizzle-orm';
import { apiToken, serverSettings, session, user } from '../db/schema';
import { createApiToken } from '../api/api';
import { addAccount, createAccount } from './account';
import { verifyPassword } from './password.js';
import { createSession } from './session';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-reset-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const T0 = Date.UTC(2026, 9, 17, 6, 0);

function reset(path: string, input: string, ...args: string[]) {
  return spawnSync('node', ['scripts/reset-password.mjs', ...args], {
    input,
    env: { ...process.env, DATABASE_PATH: path },
    encoding: 'utf8'
  });
}

describe('scripts/reset-password.mjs', () => {
  it('sets a new password, signs out every device and revokes the API token', async () => {
    const path = join(dir, 'reset.db');
    const db = openDatabase(path);
    const userId = await createAccount(
      db,
      { name: 'Albert', password: 'old-password', timeZone: 'UTC' },
      T0
    );
    createSession(db, userId, T0);
    createApiToken(db, userId, T0);

    const result = reset(path, 'new-password\nnew-password\n');
    expect(result.status, result.stderr).toBe(0);
    const hash = db.select().from(user).get()!.passwordHash;
    expect(await verifyPassword('new-password', hash)).toBe(true);
    expect(await verifyPassword('old-password', hash)).toBe(false);
    expect(db.select().from(session).all()).toHaveLength(0);
    expect(db.select().from(apiToken).all()).toHaveLength(0);
  });

  it('changes nothing when the two passwords differ or are too short', async () => {
    const path = join(dir, 'unchanged.db');
    const db = openDatabase(path);
    await createAccount(db, { name: 'Albert', password: 'old-password', timeZone: 'UTC' }, T0);
    expect(reset(path, 'new-password\nother-password\n').status).toBe(1);
    expect(reset(path, 'short\nshort\n').status).toBe(1);
    expect(await verifyPassword('old-password', db.select().from(user).get()!.passwordHash)).toBe(
      true
    );
  });

  it('says so when there is no account yet', () => {
    const path = join(dir, 'empty.db');
    openDatabase(path);
    const result = reset(path, 'new-password\nnew-password\n');
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/no account/);
  });

  it('with several accounts, resets the administrator unless another account is named', async () => {
    const path = join(dir, 'several.db');
    const db = openDatabase(path);
    const albert = await createAccount(
      db,
      { name: 'Albert', password: 'old-password', timeZone: 'UTC' },
      T0
    );
    // Added first in the table's order would be the wrong one to pick by accident.
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0 - 1);
    createSession(db, albert, T0);
    createSession(db, bea.id, T0);
    const hashOf = (id: string) =>
      db.select().from(user).where(eq(user.id, id)).get()!.passwordHash;
    const sessionsOf = (id: string) =>
      db.select().from(session).where(eq(session.userId, id)).all().length;

    const admin = reset(path, 'admin-password\nadmin-password\n');
    expect(admin.status, admin.stderr).toBe(0);
    expect(await verifyPassword('admin-password', hashOf(albert))).toBe(true);
    expect(await verifyPassword(bea.oneTimePassword, hashOf(bea.id))).toBe(true);
    expect([sessionsOf(albert), sessionsOf(bea.id)]).toEqual([0, 1]);

    // Named, ignoring case: the password typed here is the account's own, so it need not change it.
    const named = reset(path, 'bea-password\nbea-password\n', ' bea ');
    expect(named.status, named.stderr).toBe(0);
    const row = db.select().from(user).where(eq(user.id, bea.id)).get()!;
    expect(await verifyPassword('bea-password', row.passwordHash)).toBe(true);
    expect(row.mustChangePassword).toBe(false);
    expect(sessionsOf(bea.id)).toBe(0);

    const unknown = reset(path, 'x-password\nx-password\n', 'Carl');
    expect(unknown.status).toBe(1);
    expect(unknown.stderr).toMatch(/No account is named Carl/);
  });

  it('finds a name typed with a combining accent, and refuses an empty name instead of picking the administrator', async () => {
    const path = join(dir, 'names.db');
    const db = openDatabase(path);
    const albert = await createAccount(
      db,
      { name: 'Albert', password: 'old-password', timeZone: 'UTC' },
      T0
    );
    const ase = await addAccount(db, { name: 'Åse', timeZone: 'UTC' }, T0 + 1);
    const hashOf = (id: string) =>
      db.select().from(user).where(eq(user.id, id)).get()!.passwordHash;

    for (const blank of ['', '   ']) {
      const refused = reset(path, 'new-password\nnew-password\n', blank);
      expect(refused.status).toBe(1);
      expect(refused.stderr).toMatch(/Name the account/);
    }
    expect(await verifyPassword('old-password', hashOf(albert))).toBe(true);

    const named = reset(path, 'ase-password\nase-password\n', 'A\u030ASE');
    expect(named.status, named.stderr).toBe(0);
    expect(await verifyPassword('ase-password', hashOf(ase.id))).toBe(true);
  });

  it('turns password sign-in back on: the way in when single sign-on is gone or broken', async () => {
    const path = join(dir, 'passwords-off.db');
    const db = openDatabase(path);
    await createAccount(db, { name: 'Albert', password: 'old-password', timeZone: 'UTC' }, T0);
    db.update(serverSettings).set({ passwordSignIn: false }).run();
    const result = reset(path, 'new-password\nnew-password\n');
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toMatch(/Password sign-in was off and is on again/);
    expect(db.select().from(serverSettings).get()!.passwordSignIn).toBe(true);
  });
});
