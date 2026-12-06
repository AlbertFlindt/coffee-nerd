import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createAccount } from '#lib/server/auth/account.ts';
import { createSession, validateSession } from '#lib/server/auth/session.ts';
import { openDatabase } from '#lib/server/db/client.ts';

// "Download backup" holds every account's journal and password hash: the administrator's only.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-backup-route-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = openDatabase(join(dir, 'backup.db'));

vi.mock('#lib/server/db/connection.ts', () => ({ getDb: () => db }));

const { POST } = await import('./+server');

const T0 = Date.UTC(2026, 11, 6, 9, 0);
const adminId = await createAccount(
  db,
  { name: 'Albert', password: 'espresso-at-dawn', timeZone: 'UTC' },
  T0
);
// A second account written straight into the database, with a known password and no step in between.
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
const backUp = (user: ReturnType<typeof signedIn>) => POST({ locals: { user } } as never);

function statusOf(run: () => unknown): number | null {
  return refusalOf(run)?.status ?? null;
}

function refusalOf(run: () => unknown): { status: number; message: string } | null {
  try {
    run();
    return null;
  } catch (thrown) {
    if (isHttpError(thrown)) return { status: thrown.status, message: thrown.body.message };
    throw thrown;
  }
}

describe('Download backup', () => {
  it('the administrator gets the whole database as a file', async () => {
    const response = (await backUp(signedIn(adminId))) as Response;
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/vnd.sqlite3');
    expect(response.headers.get('content-disposition')).toMatch(/coffee-nerd-backup-.*\.db/);
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it('another account gets 403 and no file; no one signed in gets 401', () => {
    // Said as a download, not as a page.
    expect(refusalOf(() => backUp(signedIn('second')))).toEqual({
      status: 403,
      message: 'Only the administrator can download the backup of this server.'
    });
    expect(statusOf(() => backUp(null))).toBe(401);
  });
});
