import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Worker } from 'node:worker_threads';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { openDatabase } from './client';
import { BUSY_TIMEOUT } from './sqlite.js';

// Several people saving at once (docs/SPEC.md §3, "Several at once"): a connection waits for another's
// write instead of failing with SQLITE_BUSY.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-busy-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

let counter = 0;
function database() {
  const path = join(dir, `busy-${counter++}.db`);
  const db = openDatabase(path);
  db.$client.exec('create table hammer (id integer primary key, who text not null)');
  return { path, db };
}

function writer(data: Record<string, unknown>) {
  const worker = new Worker(new URL('./writer.worker.mjs', import.meta.url), { workerData: data });
  const messages: unknown[] = [];
  const done = new Promise<void>((resolve, reject) => {
    worker.on('error', reject);
    worker.on('exit', () => resolve());
  });
  const first = new Promise<unknown>((resolve) => worker.once('message', resolve));
  worker.on('message', (m) => messages.push(m));
  return { first, done, messages };
}

describe('busy_timeout', () => {
  it('is set beside WAL on every connection the app opens', () => {
    const { db } = database();
    expect(db.$client.pragma('busy_timeout', { simple: true })).toBe(BUSY_TIMEOUT);
    expect(db.$client.pragma('journal_mode', { simple: true })).toBe('wal');
    expect(db.$client.pragma('foreign_keys', { simple: true })).toBe(1);
  });

  it("makes a write wait for another connection's write to finish instead of failing", async () => {
    const { path, db } = database();
    const holder = writer({ path, mode: 'hold', holdMs: 300 });
    await holder.first;
    const started = Date.now();
    db.$client.prepare("insert into hammer (who) values ('app')").run();
    expect(Date.now() - started).toBeGreaterThanOrEqual(150);
    await holder.done;
    expect(db.$client.prepare('select who from hammer order by id').pluck().all()).toEqual([
      'holder',
      'app'
    ]);
  });

  it('without it, the same write fails at once with SQLITE_BUSY', async () => {
    const { path } = database();
    const impatient = new Database(path);
    impatient.pragma('busy_timeout = 0');
    const holder = writer({ path, mode: 'hold', holdMs: 300 });
    await holder.first;
    expect(() => impatient.prepare("insert into hammer (who) values ('app')").run()).toThrow(
      /SQLITE_BUSY|database is locked/
    );
    await holder.done;
    impatient.close();
  });

  it('two connections writing as fast as they can lose nothing', async () => {
    const { path, db } = database();
    const writes = 200;
    const a = writer({ path, mode: 'hammer', who: 'a', writes });
    const b = writer({ path, mode: 'hammer', who: 'b', writes });
    await Promise.all([a.done, b.done]);
    expect([...a.messages, ...b.messages]).toEqual([{ failures: 0 }, { failures: 0 }]);
    expect(db.$client.prepare('select count(*) from hammer').pluck().get()).toBe(2 * writes);
  });
});
