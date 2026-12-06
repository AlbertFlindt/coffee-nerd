// Restoring a backup in the app (docs/SPEC.md §3, "Restore a backup"): the file "Download backup" saved
// is checked on a temporary copy beside the database, never on the live one, and brought up to date
// there; only then is the current database kept beside it as coffee-nerd-before-restore-<time>.db and the
// checked copy put in its place. Everything here is synchronous, so no request runs in between: two
// restores, or a restore and "Create your account", take turns.
import { existsSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { openDatabase, type Db } from './client';
import { MIGRATIONS_FOLDER } from './paths';

/** Why a backup was not restored; the message can be shown as it is. Nothing was changed. */
export class BackupProblem extends Error {
  constructor(message: string) {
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
    const objects = raw.prepare('select type, name from sqlite_master').all() as {
      type: string;
      name: string;
    }[];
    const tables = new Set(objects.filter((o) => o.type === 'table').map((o) => o.name));
    // The app makes no triggers and one view (shot_facts, made again on every start): a backup
    // with others was changed by something else.
    const foreign = objects.some(
      (o) => o.type === 'trigger' || (o.type === 'view' && o.name !== 'shot_facts')
    );
    if (foreign || !REQUIRED_TABLES.every((t) => tables.has(t)))
      throw new BackupProblem(RESTORE_PROBLEMS.notBackup);

    // Its migrations must all be this app's, or older: a newer backup's tables this app does not know.
    const known = readMigrationFiles({ migrationsFolder }).map((m) => m.folderMillis);
    const latest = Math.max(...known);
    const applied = raw
      .prepare('select created_at from __drizzle_migrations')
      .pluck()
      .all()
      .map(Number);
    if (applied.some((at) => at > latest)) throw new BackupProblem(RESTORE_PROBLEMS.newer);
    if (applied.length === 0 || applied.some((at) => !known.includes(at)))
      throw new BackupProblem(RESTORE_PROBLEMS.notBackup);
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
  // A clean close leaves no log; one left by another process belongs to the old file.
  rmSync(`${databasePath}-wal`, { force: true });
  rmSync(`${databasePath}-shm`, { force: true });
  renameSync(checked, databasePath);
  const db = openDatabase(databasePath, migrationsFolder);
  db.$client.exec('delete from session');
  return { db, kept };
}
