// Restoring a backup in the app (docs/SPEC.md §3, "Restore a backup"): the file "Download backup" saved
// is checked on a temporary copy beside the database, never on the live one, and brought up to date
// there; only then is the current database kept beside it as coffee-nerd-before-restore-<time>.db and the
// checked copy put in its place. Everything here is synchronous, so no request runs in between: two
// restores, or a restore and "Create your account", take turns.
import {
  closeSync,
  existsSync,
  fsyncSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync
} from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { openDatabase, type Db } from './client';
import { MIGRATIONS_FOLDER } from './paths';

/** Why a backup was not restored; the message can be shown as it is. Nothing was changed. */
export class BackupProblem extends Error {
  /** 400 for the file; 403 when the server refuses anyone to restore now (checked at the swap). */
  constructor(
    message: string,
    readonly status: 400 | 403 = 400
  ) {
    super(message);
    this.name = 'BackupProblem';
  }
}

export const RESTORE_PROBLEMS = {
  notBackup: 'This file is not a Coffee Nerd backup. Choose the file "Download backup" saved.',
  damaged: 'This backup is damaged and cannot be restored. Nothing was changed.',
  newer:
    'This backup comes from a newer version of Coffee Nerd. Update this server first, then restore it.',
  noAccount:
    'This backup has no administrator, so nobody could manage the server. Nothing was changed.'
} as const;

/** Every SQLite file starts with these 16 bytes. */
const SQLITE_HEADER = 'SQLite format 3\0';

/** Tables every Coffee Nerd database has had since its first schema (migration 0001). */
const REQUIRED_TABLES = [
  '__drizzle_migrations',
  'user',
  'session',
  'user_settings',
  'app_state',
  'bean',
  'gear',
  'recipe',
  'shot',
  'tag',
  'shot_tag'
];

/** The CHECK constraints in a CREATE TABLE statement, as written. */
function checksOf(sql: string): string[] {
  const checks: string[] = [];
  for (const match of sql.matchAll(/\bcheck\s*\(/gi)) {
    let depth = 0;
    let end = match.index + match[0].length - 1;
    for (; end < sql.length; end++) {
      if (sql[end] === '(') depth++;
      else if (sql[end] === ')' && --depth === 0) break;
    }
    checks.push(sql.slice(match.index, end + 1).replace(/\s+/g, ' '));
  }
  return checks;
}

/**
 * Everything about a database's schema that changes what the app reads or writes, in a form two
 * databases can be compared by: tables with their columns (type, default, generated), CHECK
 * constraints, foreign keys and indexes (unique, partial, expressions); triggers and views by name.
 * SQLite's own tables, the migrator's (its shape changed with drizzle versions; only created_at is read)
 * and the shot_facts view (made again on every start) are left out.
 */
function schemaOf(db: Database.Database): unknown[] {
  const objects = db
    .prepare(
      "select type, name, sql from sqlite_master where type in ('table', 'view', 'trigger') and name not like 'sqlite\\_%' escape '\\' order by type, name"
    )
    .all() as { type: string; name: string; sql: string | null }[];
  return objects
    .filter((o) => o.name !== '__drizzle_migrations')
    .filter((o) => !(o.type === 'view' && o.name === 'shot_facts'))
    .map((o) => {
      if (o.type !== 'table') return [o.type, o.name];
      const table = JSON.stringify(o.name);
      return [
        o.type,
        o.name,
        db.prepare(`pragma table_xinfo(${table})`).all(),
        checksOf(o.sql ?? ''),
        db.prepare(`pragma foreign_key_list(${table})`).all(),
        (
          db.prepare(`pragma index_list(${table})`).all() as {
            name: string;
            unique: number;
            origin: string;
            partial: number;
          }[]
        )
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((index) => [
            index.name,
            index.unique,
            index.origin,
            index.partial,
            db.prepare(`pragma index_xinfo(${JSON.stringify(index.name)})`).all(),
            // A partial index's WHERE and an index on an expression are only in its statement.
            String(
              db.prepare('select sql from sqlite_master where name = ?').pluck().get(index.name) ??
                ''
            ).replace(/\s+/g, ' ')
          ])
      ];
    });
}

/** The temporary copy and the files SQLite may put beside it. */
function removeWithLog(path: string): void {
  for (const file of [path, `${path}-wal`, `${path}-shm`, `${path}-journal`])
    rmSync(file, { force: true });
}

/**
 * Checks an uploaded backup and brings it up to date, on a temporary copy in the database's folder
 * (the same disk, so putting it in place is a rename). Returns that copy's path; throws BackupProblem,
 * leaving nothing behind, when it is not a Coffee Nerd backup this server can restore.
 */
export function checkBackup(
  bytes: Uint8Array,
  databasePath: string,
  migrationsFolder = MIGRATIONS_FOLDER
): string {
  if (
    bytes.length < 512 ||
    Buffer.from(bytes.subarray(0, SQLITE_HEADER.length)).toString('latin1') !== SQLITE_HEADER
  )
    throw new BackupProblem(RESTORE_PROBLEMS.notBackup);

  const copy = join(dirname(databasePath), `.coffee-nerd-restore-${randomUUID()}.db`);
  writeFileSync(copy, bytes, { mode: 0o600 });
  try {
    checkCopy(copy, migrationsFolder);
    return copy;
  } catch (problem) {
    removeWithLog(copy);
    throw problem;
  }
}

function checkCopy(copy: string, migrationsFolder: string): void {
  let raw: Database.Database | null = null;
  try {
    raw = new Database(copy, { fileMustExist: true });
    // Nothing the file brings along (a view, a trigger) runs app-defined functions while it is read.
    raw.pragma('trusted_schema = OFF');
    if (raw.pragma('integrity_check', { simple: true }) !== 'ok')
      throw new BackupProblem(RESTORE_PROBLEMS.damaged);
    const tables = new Set(
      raw.prepare("select name from sqlite_master where type = 'table'").pluck().all() as string[]
    );
    if (!REQUIRED_TABLES.every((t) => tables.has(t)))
      throw new BackupProblem(RESTORE_PROBLEMS.notBackup);

    // Its migrations must be this app's first ones, in order (the migrator only ever adds the ones
    // after the last it finds): a newer backup has tables this app does not know.
    const known = readMigrationFiles({ migrationsFolder }).sort(
      (a, b) => a.folderMillis - b.folderMillis
    );
    const latest = known[known.length - 1].folderMillis;
    const applied = (
      raw.prepare('select created_at from __drizzle_migrations').pluck().all() as unknown[]
    )
      .map(Number)
      .sort((a, b) => a - b);
    if (applied.some((at) => at > latest)) throw new BackupProblem(RESTORE_PROBLEMS.newer);
    if (applied.length === 0 || applied.some((at, i) => at !== known[i]?.folderMillis))
      throw new BackupProblem(RESTORE_PROBLEMS.notBackup);

    // Its schema must be exactly what those migrations make: no trigger, no other view, no column
    // default, generated column, CHECK, index or foreign key changed by something else. Compared
    // before anything in the file runs (migrating writes to its tables).
    const expected = new Database(':memory:');
    try {
      for (const migration of known.slice(0, applied.length))
        for (const statement of migration.sql) if (statement.trim()) expected.exec(statement);
      if (JSON.stringify(schemaOf(raw)) !== JSON.stringify(schemaOf(expected)))
        throw new BackupProblem(RESTORE_PROBLEMS.notBackup);
    } finally {
      expected.close();
    }
  } catch (problem) {
    if (problem instanceof BackupProblem) throw problem;
    // SQLite itself refused the file ("file is not a database", "database disk image is malformed").
    throw new BackupProblem(RESTORE_PROBLEMS.damaged);
  } finally {
    raw?.close();
  }

  // Brought up to date as the app opens any database: a backup from before 0009 gets its
  // administrator here.
  let db: Db | null = null;
  try {
    db = openDatabase(copy, migrationsFolder);
    const admins = db.$client
      .prepare('select count(*) from user where is_admin = 1')
      .pluck()
      .get() as number;
    if (admins === 0) throw new BackupProblem(RESTORE_PROBLEMS.noAccount);
    // A backup has no sign-ins; a database copied by hand might.
    db.$client.exec('delete from session');
  } catch (problem) {
    if (problem instanceof BackupProblem) throw problem;
    console.error('A backup could not be brought up to date', problem);
    throw new BackupProblem(RESTORE_PROBLEMS.damaged);
  } finally {
    db?.$client.close();
  }
}

/** Makes a rename in `folder` survive a power cut (where the file system allows it). */
function syncFolder(folder: string): void {
  let fd: number | undefined;
  try {
    fd = openSync(folder, 'r');
    fsyncSync(fd);
  } catch {
    // Not every file system lets a folder be synced; the rename itself is still atomic.
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

/** coffee-nerd-before-restore-2026-12-06-134905.db (UTC), unused in `folder`. */
function keptPath(folder: string, now: number): string {
  const stamp = new Date(now).toISOString().slice(0, 19).replace('T', '-').replace(/:/g, '');
  for (let n = 1; ; n++) {
    const path = join(folder, `coffee-nerd-before-restore-${stamp}${n > 1 ? `-${n}` : ''}.db`);
    if (!existsSync(path)) return path;
  }
}

/**
 * Puts a checked backup (from checkBackup) in place of the database at `databasePath`: the current one
 * is first written, whole and consistent, beside it (VACUUM INTO reads it in one transaction, the
 * write-ahead log included); its connection is closed (which also folds its log in and removes it),
 * the checked copy renamed over it, and the file opened again. Every sign-in is gone: the backup has
 * none. Returns the new connection and where the earlier database is kept. If anything fails after the
 * current connection closed, the caller opens `databasePath` again.
 */
export function swapIn(
  current: Db,
  databasePath: string,
  checked: string,
  now: number,
  migrationsFolder = MIGRATIONS_FOLDER
): { db: Db; kept: string } {
  const kept = keptPath(dirname(databasePath), now);
  try {
    current.$client.prepare('vacuum into ?').run(kept);
  } catch (problem) {
    removeWithLog(checked);
    rmSync(kept, { force: true });
    throw problem;
  }
  current.$client.close();
  try {
    // A clean close leaves no log; one left by another process belongs to the old file and must
    // never be read as the backup's.
    rmSync(`${databasePath}-wal`, { force: true });
    rmSync(`${databasePath}-shm`, { force: true });
    // Same folder, so one atomic rename: the path always names a whole database, the old or the new.
    renameSync(checked, databasePath);
  } catch (problem) {
    removeWithLog(checked);
    throw problem;
  }
  syncFolder(dirname(databasePath));
  const db = openDatabase(databasePath, migrationsFolder);
  db.$client.exec('delete from session');
  return { db, kept };
}
