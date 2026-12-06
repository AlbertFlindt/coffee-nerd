import {
  cpSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it } from 'vitest';
import { createSession } from '../auth/session';
import { openDatabase, type Db } from './client';
import { backupDatabase } from './export';
import { MIGRATIONS_FOLDER } from './paths';
import { BackupProblem, checkBackup, RESTORE_PROBLEMS, swapIn } from './restore';
import { seedReferenceSetup } from './seed';
import { seedShotHistory } from './seed-history';

// Restoring a backup (docs/SPEC.md §3, "Restore a backup"): checked on a temporary copy, then put in
// place of the database, the current one kept beside it.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-restore-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 11, 6, 9, 0);
let counter = 0;

/** A server folder of its own (as /data), with its database, seeded with `name`'s journal. */
function server(name = 'Demo', history = false): { folder: string; path: string; db: Db } {
  const folder = mkdtempSync(join(dir, 'server-'));
  const path = join(folder, 'coffee-nerd.db');
  const db = openDatabase(path);
  const ids = seedReferenceSetup(db, { now: T0, name, passwordHash: 'x' });
  if (history) seedShotHistory(db, ids, T0);
  return { folder, path, db };
}

/** "Download backup" of a server whose journal is `name`'s. */
function backupOf(name: string, history = false): Uint8Array {
  const other = server(name, history);
  const bytes = new Uint8Array(backupDatabase(other.db));
  other.db.$client.close();
  return bytes;
}

function problemOf(run: () => unknown): string | null {
  try {
    run();
    return null;
  } catch (thrown) {
    if (thrown instanceof BackupProblem) return thrown.message;
    throw thrown;
  }
}

/** The folder holds only the database (and its log while open): no temporary copy left behind. */
const leftovers = (folder: string) =>
  readdirSync(folder).filter((f) => !/^coffee-nerd\.db(-wal|-shm)?$/.test(f));

/** A copy of the migrations before `index`, as a server from before it had them. */
function migrationsBefore(index: number) {
  const before = mkdtempSync(join(dir, 'migrations-'));
  cpSync(MIGRATIONS_FOLDER, before, { recursive: true });
  const journalPath = join(before, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  for (const entry of journal.entries.filter((e: { idx: number }) => e.idx >= index))
    rmSync(join(before, `${entry.tag}.sql`));
  journal.entries = journal.entries.filter((e: { idx: number }) => e.idx < index);
  writeFileSync(journalPath, JSON.stringify(journal));
  return before;
}

describe('checking a backup before it is restored', () => {
  it('refuses a file that is not SQLite, and leaves nothing behind', () => {
    const { folder, path } = server();
    const text = new TextEncoder().encode('{"format":"coffee-nerd-export"}');
    expect(problemOf(() => checkBackup(text, path))).toBe(RESTORE_PROBLEMS.notBackup);
    expect(problemOf(() => checkBackup(new Uint8Array(), path))).toBe(RESTORE_PROBLEMS.notBackup);
    expect(leftovers(folder)).toEqual([]);
  });

  it('refuses a damaged backup', () => {
    const { folder, path } = server();
    const bytes = backupOf('Bea', true);
    // Overwrite pages in the middle of the file: the header still says SQLite.
    const damaged = bytes.slice();
    for (let i = 8192; i < damaged.length - 4096; i += 4096) damaged.fill(0xa5, i + 100, i + 900);
    expect(problemOf(() => checkBackup(damaged, path))).toBe(RESTORE_PROBLEMS.damaged);
    // Cut short: SQLite finds pages missing.
    expect(problemOf(() => checkBackup(bytes.slice(0, 8192), path))).toBe(RESTORE_PROBLEMS.damaged);
    expect(leftovers(folder)).toEqual([]);
  });

  it('refuses an SQLite database that is not Coffee Nerd’s', () => {
    const { folder, path } = server();
    const otherFile = join(dir, `other-${counter++}.db`);
    const other = new Database(otherFile);
    other.exec('create table notes (id integer primary key, text text)');
    other.close();
    expect(problemOf(() => checkBackup(readFileSync(otherFile), path))).toBe(
      RESTORE_PROBLEMS.notBackup
    );
    expect(leftovers(folder)).toEqual([]);
  });

  it('refuses a backup with something the app never makes in it, such as a trigger', () => {
    const { path } = server();
    const file = join(dir, `trigger-${counter++}.db`);
    writeFileSync(file, backupOf('Bea'));
    const raw = new Database(file);
    raw.exec(
      'create trigger make_admin after insert on user begin update user set is_admin = 1; end'
    );
    raw.close();
    expect(problemOf(() => checkBackup(readFileSync(file), path))).toBe(RESTORE_PROBLEMS.notBackup);
  });

  it.each([
    ['a column the app does not have', 'alter table user add column x integer', null],
    ['a view the app never makes', 'create view everyone as select * from user', null],
    ['a unique index taken away', 'drop index user_name_key_unique', null],
    ['an index of its own', 'create index extra on shot (brewed_at)', null]
  ])('refuses a backup whose schema was changed: %s', (_, change, more) => {
    const { folder, path } = server();
    const file = join(dir, `schema-${counter++}.db`);
    writeFileSync(file, backupOf('Bea'));
    const raw = new Database(file);
    raw.exec(change);
    if (more) raw.exec(more);
    raw.close();
    expect(problemOf(() => checkBackup(readFileSync(file), path))).toBe(RESTORE_PROBLEMS.notBackup);
    expect(leftovers(folder)).toEqual([]);
  });

  it.each([
    ['user', '`is_admin` integer DEFAULT false', '`is_admin` integer DEFAULT true'],
    ['server_settings', '"server_settings"."id" = 1', '1']
  ])('refuses a backup whose %s table was changed in place: %s', (table, from, to) => {
    const { path } = server();
    const file = join(dir, `rebuilt-${counter++}.db`);
    writeFileSync(file, backupOf('Bea'));
    const raw = new Database(file);
    const sql = raw
      .prepare('select sql from sqlite_master where name = ?')
      .pluck()
      .get(table) as string;
    expect(sql).toContain(from);
    raw.unsafeMode(true);
    raw.pragma('writable_schema = on');
    raw
      .prepare('update sqlite_master set sql = ? where name = ?')
      .run(sql.replace(from, to), table);
    raw.close();
    expect(problemOf(() => checkBackup(readFileSync(file), path))).toBe(RESTORE_PROBLEMS.notBackup);
  });

  it('refuses a backup that skipped a migration (the migrator would never add it)', () => {
    const { path } = server();
    const file = join(dir, `gap-${counter++}.db`);
    writeFileSync(file, backupOf('Bea'));
    const raw = new Database(file);
    raw
      .prepare(
        'delete from __drizzle_migrations where created_at = (select min(created_at) from __drizzle_migrations)'
      )
      .run();
    raw.close();
    expect(problemOf(() => checkBackup(readFileSync(file), path))).toBe(RESTORE_PROBLEMS.notBackup);
  });

  it('refuses a backup from a newer Coffee Nerd, whose migrations this server does not have', () => {
    const { folder, path } = server();
    const file = join(dir, `newer-${counter++}.db`);
    writeFileSync(file, backupOf('Bea'));
    const raw = new Database(file);
    raw
      .prepare('insert into __drizzle_migrations (hash, created_at) values (?, ?)')
      .run('a-later-migration', Date.UTC(2030, 0, 1));
    raw.close();
    expect(problemOf(() => checkBackup(readFileSync(file), path))).toBe(RESTORE_PROBLEMS.newer);
    expect(leftovers(folder)).toEqual([]);
  });

  it('refuses a backup with no account in it: nobody could sign in', () => {
    const { path } = server();
    const empty = openDatabase(join(dir, `empty-${counter++}.db`));
    const bytes = new Uint8Array(backupDatabase(empty));
    empty.$client.close();
    expect(problemOf(() => checkBackup(bytes, path))).toBe(RESTORE_PROBLEMS.noAccount);
  });

  it('takes a backup from an older version: brought up to date, its oldest account the administrator', () => {
    const { folder, path } = server();
    const oldFile = join(dir, `old-${counter++}.db`);
    const old = openDatabase(oldFile, migrationsBefore(9));
    old.$client
      .prepare(
        "insert into user (id, name, password_hash, created_at, updated_at) values ('bea', 'Bea', 'x', 1, 1)"
      )
      .run();
    const bytes = new Uint8Array(backupDatabase(old));
    old.$client.close();

    const checked = checkBackup(bytes, path);
    expect(checked.startsWith(folder)).toBe(true);
    const copy = openDatabase(checked);
    expect(copy.$client.prepare('select name, is_admin from user').all()).toEqual([
      { name: 'Bea', is_admin: 1 }
    ]);
    copy.$client.close();
    rmSync(checked);
  });

  it('never changes the live database while checking', () => {
    const { db, path } = server('Albert');
    const before = db.$client.prepare('select * from user').all();
    rmSync(checkBackup(backupOf('Bea'), path));
    expect(db.$client.prepare('select * from user').all()).toEqual(before);
  });
});

describe('putting a checked backup in place', () => {
  it('keeps the current database beside it, complete, and the app reads the backup at once', () => {
    const { db, folder, path } = server('Albert', true);
    createSession(db, db.$client.prepare('select id from user').pluck().get() as string, T0);
    // Shots still only in the write-ahead log belong in the kept copy too.
    db.$client.pragma('wal_autocheckpoint = 0');
    db.$client.prepare("update user set name = 'Albert K' where name = 'Albert'").run();
    const shots = db.$client.prepare('select count(*) from shot').pluck().get();

    const checked = checkBackup(backupOf('Bea'), path);
    const now = Date.UTC(2026, 11, 6, 13, 49, 5);
    const { db: restored, kept } = swapIn(db, path, checked, now);

    expect(kept).toBe(join(folder, 'coffee-nerd-before-restore-2026-12-06-134905.db'));
    const keptDb = new Database(kept, { readonly: true });
    expect(keptDb.pragma('integrity_check', { simple: true })).toBe('ok');
    expect(keptDb.prepare('select name from user').pluck().all()).toEqual(['Albert K']);
    expect(keptDb.prepare('select count(*) from shot').pluck().get()).toBe(shots);
    keptDb.close();

    expect(restored.$client.prepare('select name from user').pluck().all()).toEqual(['Bea']);
    expect(restored.$client.prepare('select count(*) from session').pluck().get()).toBe(0);
    expect(db.$client.open).toBe(false);
    // Opened again later (a restart), the file is the backup.
    restored.$client.close();
    expect(openDatabase(path).$client.prepare('select name from user').pluck().all()).toEqual([
      'Bea'
    ]);
    expect(existsSync(checked)).toBe(false);
  });

  it('two restores in the same second keep both earlier databases', () => {
    const first = server('Albert');
    const now = Date.UTC(2026, 11, 6, 13, 49, 5);
    const one = swapIn(first.db, first.path, checkBackup(backupOf('Bea'), first.path), now);
    const two = swapIn(one.db, first.path, checkBackup(backupOf('Cleo'), first.path), now);
    expect(two.kept).not.toBe(one.kept);
    const names = (file: string) =>
      new Database(file, { readonly: true }).prepare('select name from user').pluck().all();
    expect(names(one.kept)).toEqual(['Albert']);
    expect(names(two.kept)).toEqual(['Bea']);
    two.db.$client.close();
  });
});
