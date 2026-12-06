import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isHttpError } from '@sveltejs/kit';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { addAccount } from '#lib/server/auth/account.ts';
import { createSession, validateSession } from '#lib/server/auth/session.ts';
import { openDatabase } from '#lib/server/db/client.ts';
import { seedReferenceSetup } from '#lib/server/db/seed.ts';
import { seedShotHistory } from '#lib/server/db/seed-history.ts';

// Every journal is private: a page opened with another account's id answers 404, as for an id that
// does not exist, so it reveals nothing (docs/SPEC.md §3, `user`). The repository functions behind them
// are tested in src/lib/server/db/privacy.test.ts.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-route-privacy-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const db = openDatabase(join(dir, 'privacy.db'));
vi.mock('#lib/server/db/connection.ts', () => ({ getDb: () => db }));

const NOW = Date.now();
const demo = seedReferenceSetup(db, {
  now: NOW - 200 * 86_400_000,
  name: 'Demo',
  passwordHash: 'x'
});
seedShotHistory(db, demo, NOW);
const shotId = (
  db.$client.prepare('select id from shot where owner_id = ? limit 1').get(demo.userId) as {
    id: string;
  }
).id;
const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, NOW);
const signedIn = (id: string) => validateSession(db, createSession(db, id, NOW), NOW);

const PAGES = {
  'journal/[id]': await import('./journal/[id]/+page.server'),
  'journal/[id]/edit': await import('./journal/[id]/edit/+page.server'),
  'library/beans/[id]': await import('./library/beans/[id]/+page.server'),
  'library/beans/[id]/edit': await import('./library/beans/[id]/edit/+page.server'),
  'library/gear/[id]': await import('./library/gear/[id]/+page.server'),
  'library/puck-prep/routine/[id]': await import('./library/puck-prep/routine/[id]/+page.server')
};

async function statusOf(path: keyof typeof PAGES, params: Record<string, string>, userId = bea.id) {
  const page = PAGES[path] as { load: (event: never) => unknown };
  const url = new URL('http://localhost/');
  try {
    await page.load({
      locals: { user: signedIn(userId) },
      params,
      url,
      cookies: { get: () => undefined }
    } as never);
    return 200;
  } catch (thrown) {
    if (isHttpError(thrown)) return thrown.status;
    throw thrown;
  }
}

describe('another account’s ids in a page address', () => {
  it('open nothing: every page answers 404', async () => {
    expect(await statusOf('journal/[id]', { id: shotId })).toBe(404);
    expect(await statusOf('journal/[id]/edit', { id: shotId })).toBe(404);
    expect(await statusOf('library/beans/[id]', { id: demo.beanId })).toBe(404);
    expect(await statusOf('library/beans/[id]/edit', { id: demo.beanId })).toBe(404);
    expect(await statusOf('library/gear/[id]', { id: demo.machineId })).toBe(404);
    expect(await statusOf('library/puck-prep/routine/[id]', { id: demo.routineId })).toBe(404);
    // The same addresses open for their own account.
    expect(await statusOf('journal/[id]', { id: shotId }, demo.userId)).toBe(200);
    expect(await statusOf('library/beans/[id]', { id: demo.beanId }, demo.userId)).toBe(200);
    expect(await statusOf('library/gear/[id]', { id: demo.machineId }, demo.userId)).toBe(200);
  });
});
