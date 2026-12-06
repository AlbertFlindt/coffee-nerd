import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { isHttpError, isRedirect } from '@sveltejs/kit';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createSession, validateSession } from '#lib/server/auth/session.ts';
import { seedReferenceSetup } from '#lib/server/db/seed.ts';

// Automatic backups in Administration › Backup against the app's real connection on a database of its
// own (docs/SPEC.md §3, "Automatic backups"): made, listed, downloaded and restored.
const paths = await vi.hoisted(async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-automatic-route-'));
  return { dir, database: join(dir, 'data', 'coffee-nerd.db') };
});
vi.mock('$app/env/private', () => ({
  DATABASE_PATH: paths.database,
  BODY_SIZE_LIMIT: '16M',
  OIDC_ISSUER: undefined,
  OIDC_CLIENT_ID: undefined,
  OIDC_CLIENT_SECRET: undefined,
  OIDC_NAME: undefined,
  TRUSTED_HEADER: undefined,
  TRUSTED_PROXY: undefined
}));
afterAll(() => rmSync(paths.dir, { recursive: true, force: true }));

const { getDb } = await import('#lib/server/db/connection.ts');
const { automaticBackups } = await import('#lib/server/backups/automatic.ts');
const administration = await import('./+page.server');
const download = await import('../backup/automatic/+server');

const T0 = Date.UTC(2026, 11, 6, 9, 0);
const folder = join(paths.dir, 'data', 'backups');

seedReferenceSetup(getDb(), { now: T0, name: 'Albert', passwordHash: 'x' });
getDb()
  .$client.prepare(
    "insert into user (id, name, name_key, password_hash, created_at, updated_at) values ('bea', 'Bea', 'bea', 'x', ?, ?)"
  )
  .run(T0 + 1, T0 + 1);

const signedIn = (name: string) => {
  const id = getDb().$client.prepare('select id from user where name = ?').pluck().get(name);
  return validateSession(getDb(), createSession(getDb(), id as string, T0), T0);
};

function form(fields: Record<string, string>) {
  const body = new FormData();
  for (const [key, value] of Object.entries(fields)) body.set(key, value);
  return new Request('http://localhost/', { method: 'POST', body });
}

/** The status an action or endpoint answered with: thrown (redirect, error) or returned. */
async function outcome(run: () => unknown): Promise<{ status: number; [key: string]: unknown }> {
  try {
    const result = (await run()) as { status: number; data?: unknown };
    return result instanceof Response ? { status: result.status } : result;
  } catch (thrown) {
    if (isRedirect(thrown)) return { status: thrown.status, location: thrown.location };
    if (isHttpError(thrown)) return { status: thrown.status };
    throw thrown;
  }
}

const cookies = { delete: vi.fn(), set: vi.fn(), get: () => undefined };
const load = (user: ReturnType<typeof signedIn>) =>
  administration.load({ locals: { user } } as never) as Exclude<
    Awaited<ReturnType<typeof administration.load>>,
    void
  >;

describe('Automatic backups in Administration', () => {
  let name = '';

  it('a backup made by the scheduler is listed with its day, time and size, and when the next runs', async () => {
    expect(load(signedIn('Albert')).automatic.backups).toEqual([]);
    expect(await automaticBackups.run()).toBe('written');
    [name] = readdirSync(folder);
    const { automatic } = load(signedIn('Albert'));
    expect(automatic.backups).toEqual([
      expect.objectContaining({
        name,
        day: expect.stringMatching(/^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+$/),
        line: expect.stringMatching(/^\d\d:\d\d · \d+ KB$/)
      })
    ]);
    expect(automatic.next).toMatch(/ at 03:00$/);
    expect(automatic.problem).toBeNull();
  });

  it('opens with a stored time zone this runtime does not know, read as UTC', () => {
    getDb().$client.prepare("update user_settings set time_zone = 'Mars/Olympus_Mons'").run();
    try {
      const { automatic } = load(signedIn('Albert'));
      expect(automatic.next).toMatch(/ at 03:00$/);
      expect(automatic.backups).toHaveLength(1);
    } finally {
      getDb().$client.prepare("update user_settings set time_zone = 'Europe/Copenhagen'").run();
    }
  });

  it('downloads to the administrator only, and only the folder’s own files', async () => {
    const response = (await download.POST({
      locals: { user: signedIn('Albert') },
      request: form({ name })
    } as never)) as Response;
    expect(response.headers.get('content-disposition')).toBe(`attachment; filename="${name}"`);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(Buffer.from(await response.arrayBuffer())).toEqual(readFileSync(join(folder, name)));

    expect(
      await outcome(() =>
        download.POST({ locals: { user: signedIn('Bea') }, request: form({ name }) } as never)
      )
    ).toEqual({ status: 403 });
    const refused = await Promise.resolve(
      download.POST({ locals: { user: signedIn('Bea') }, request: form({ name }) } as never)
    ).catch((thrown: { body: { message: string } }) => thrown.body.message);
    expect(refused).toBe('Only the administrator can download the backup of this server.');
    for (const asked of ['../coffee-nerd.db', `../backups/${name}`, paths.database, ''])
      expect(
        await outcome(() =>
          download.POST({
            locals: { user: signedIn('Albert') },
            request: form({ name: asked })
          } as never)
        )
      ).toEqual({ status: 404 });
  });

  it('another account cannot restore one (403)', async () => {
    expect(
      await outcome(() =>
        administration.actions.restoreAutomatic({
          locals: { user: signedIn('Bea') },
          request: form({ name }),
          cookies
        } as never)
      )
    ).toEqual({ status: 403 });
  });

  it('a name that is not one of its backups changes nothing', async () => {
    expect(
      await outcome(() =>
        administration.actions.restoreAutomatic({
          locals: { user: signedIn('Albert') },
          request: form({ name: '../coffee-nerd.db' }),
          cookies
        } as never)
      )
    ).toMatchObject({ status: 404 });
  });

  it('the administrator restores one: checked and swapped like an uploaded backup', async () => {
    // A change after the backup: the restore brings back the server as it was then.
    getDb().$client.prepare("update user set name = 'Albert K' where name = 'Albert'").run();
    const admin = signedIn('Albert K');
    expect(
      await outcome(() =>
        administration.actions.restoreAutomatic({
          locals: { user: admin },
          request: form({ name }),
          cookies
        } as never)
      )
    ).toEqual({ status: 303, location: '/login?restored' });
    expect(
      getDb().$client.prepare('select name from user order by created_at').pluck().all()
    ).toEqual(['Albert', 'Bea']);
    expect(getDb().$client.prepare('select count(*) from session').pluck().get()).toBe(0);
    // The kept copy of the data before it sits in the data folder, not among the backups.
    expect(readdirSync(join(paths.dir, 'data')).some((f) => f.includes('before-restore'))).toBe(
      true
    );
    expect(readdirSync(folder)).toEqual([name]);
  });
});
