import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createSession, validateSession } from '#lib/server/auth/session.ts';
import { openDatabase } from '#lib/server/db/client.ts';
import { backupDatabase } from '#lib/server/db/export.ts';
import { seedReferenceSetup } from '#lib/server/db/seed.ts';

// Restore a backup, in Administration and on "Create your account", against the app's real connection
// on a database of its own (docs/SPEC.md §3, "Restore a backup").
const paths = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-restore-route-'));
  return { dir, database: join(dir, 'data', 'coffee-nerd.db') };
});
vi.mock('$app/env/private', () => ({ DATABASE_PATH: paths.database, BODY_SIZE_LIMIT: '16M' }));
afterAll(() => rmSync(paths.dir, { recursive: true, force: true }));

const { getDb } = await import('#lib/server/db/connection.ts');
const administration = await import('./+page.server');
const welcome = await import('../../welcome/+page.server');

const T0 = Date.UTC(2026, 11, 6, 9, 0);
let counter = 0;

/** "Download backup" of another server whose administrator is `name`. */
function backupOf(name: string): Uint8Array {
  const other = openDatabase(join(paths.dir, `other-${counter++}.db`));
  seedReferenceSetup(other, { now: T0, name, passwordHash: 'x' });
  const bytes = new Uint8Array(backupDatabase(other));
  other.$client.close();
  return bytes;
}

const names = () =>
  getDb().$client.prepare('select name from user order by created_at').pluck().all();

function upload(bytes: Uint8Array, fields: Record<string, string> = {}) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  body.set('backup', new File([new Uint8Array(bytes)], 'coffee-nerd-backup-2026-12-06.db'));
  return new Request('http://localhost/', { method: 'POST', body });
}

/** The status an action answered with: thrown (redirect, error) or returned (fail). */
async function outcome(
  run: () => unknown
): Promise<{ status: number; location?: string; data?: unknown }> {
  try {
    const result = (await run()) as { status: number; data: unknown };
    return { status: result.status, data: result.data };
  } catch (thrown) {
    if (isRedirect(thrown)) return { status: thrown.status, location: thrown.location };
    if (isHttpError(thrown)) return { status: thrown.status };
    throw thrown;
  }
}

const cookies = { delete: vi.fn(), set: vi.fn(), get: () => undefined };
const firstRun = (bytes: Uint8Array) =>
  outcome(() =>
    welcome.actions.default({ request: upload(bytes, { start: 'restore' }), cookies } as never)
  );

describe('Restore a backup on "Create your account"', () => {
  it('a damaged file changes nothing and says why', async () => {
    const bytes = backupOf('Bea').slice(0, 8192);
    expect(await firstRun(bytes)).toMatchObject({
      status: 400,
      data: { error: 'This backup is damaged and cannot be restored. Nothing was changed.' }
    });
    expect(names()).toEqual([]);
  });

  it('puts the backup in place while no account exists, once, when two first visits race; then to sign in', async () => {
    const answers = await Promise.all([firstRun(backupOf('Albert')), firstRun(backupOf('Eve'))]);
    expect(answers).toEqual([
      { status: 303, location: '/login?restored' },
      { status: 400, data: { start: 'restore', error: 'This server already has an account.' } }
    ]);
    expect(names()).toEqual(['Albert']);
  });
});

describe('Restore a backup in Administration', () => {
  const signedIn = (name: string) => {
    const id = getDb().$client.prepare('select id from user where name = ?').pluck().get(name);
    return validateSession(getDb(), createSession(getDb(), id as string, T0), T0);
  };
  const restore = (user: ReturnType<typeof signedIn>, bytes: Uint8Array) =>
    outcome(() =>
      administration.actions.restore({ locals: { user }, request: upload(bytes), cookies } as never)
    );

  it('another account gets 403 and nothing changes', async () => {
    getDb()
      .$client.prepare(
        "insert into user (id, name, name_key, password_hash, created_at, updated_at) values ('second', 'Bea', 'bea', 'x', ?, ?)"
      )
      .run(T0 + 1, T0 + 1);
    expect(await restore(signedIn('Bea'), backupOf('Eve'))).toEqual({ status: 403 });
    expect(names()).toEqual(['Albert', 'Bea']);
  });

  it('a file that is not a backup changes nothing', async () => {
    const text = new TextEncoder().encode('not a database at all, just some words in a file');
    expect(await restore(signedIn('Albert'), text)).toMatchObject({
      status: 400,
      data: {
        restoreError:
          'This file is not a Coffee Nerd backup. Choose the file "Download backup" saved.'
      }
    });
    expect(names()).toEqual(['Albert', 'Bea']);
  });

  it('the administrator restores: the earlier database is kept, every device signed out, the app reads the backup', async () => {
    const admin = signedIn('Albert');
    signedIn('Bea');
    const before = readdirSync(join(paths.dir, 'data')).filter((f) => f.includes('before-restore'));
    cookies.delete.mockClear();

    expect(await restore(admin, backupOf('Cleo'))).toEqual({
      status: 303,
      location: '/login?restored'
    });
    expect(cookies.delete).toHaveBeenCalledWith('session', { path: '/' });
    expect(names()).toEqual(['Cleo']);
    expect(getDb().$client.prepare('select count(*) from session').pluck().get()).toBe(0);
    expect(validateSession(getDb(), 'any-token', T0)).toBeNull();

    const kept = readdirSync(join(paths.dir, 'data')).filter(
      (f) => f.includes('before-restore') && !before.includes(f)
    );
    expect(kept).toHaveLength(1);
    const keptDb = openDatabase(join(paths.dir, 'data', kept[0]));
    expect(
      keptDb.$client.prepare('select name from user order by created_at').pluck().all()
    ).toEqual(['Albert', 'Bea']);
    keptDb.$client.close();
    // No temporary copy is left in /data.
    expect(readdirSync(join(paths.dir, 'data')).filter((f) => f.startsWith('.'))).toEqual([]);
    expect(existsSync(paths.database)).toBe(true);
  });
});
