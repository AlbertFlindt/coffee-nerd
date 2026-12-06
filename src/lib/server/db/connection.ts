import { rmSync } from 'node:fs';
import { DATABASE_PATH } from '$app/env/private';
import { openDatabase, type Db } from './client';
import { checkBackup, swapIn } from './restore';

let instance: Db | undefined;

/** The app's database, opened and migrated on first use. */
export function getDb(): Db {
  instance ??= openDatabase(DATABASE_PATH);
  return instance;
}

/**
 * Restores a backup (docs/SPEC.md §3, "Restore a backup"): checks it on a temporary copy, then, if
 * `allowed` (run on the current database right before the swap) does not throw, keeps the current
 * database beside it and puts the backup in its place. Every later getDb() reads the backup; a request
 * that began before and still holds the old connection fails rather than writing into the kept file.
 * Synchronous from start to end, so no other request runs in between. Throws BackupProblem with nothing
 * changed. Returns where the earlier database is kept.
 */
export function restoreBackup(bytes: Uint8Array, now: number, allowed?: (db: Db) => void): string {
  const current = getDb();
  const checked = checkBackup(bytes, DATABASE_PATH);
  try {
    allowed?.(current);
  } catch (refused) {
    for (const file of [checked, `${checked}-wal`, `${checked}-shm`]) rmSync(file, { force: true });
    throw refused;
  }
  try {
    const { db, kept } = swapIn(current, DATABASE_PATH, checked, now);
    instance = db;
    return kept;
  } catch (failure) {
    // The app goes on with the database that is in place now; should even that not open, the next
    // getDb() tries again rather than every request using the closed connection.
    if (!current.$client.open) {
      instance = undefined;
      try {
        getDb();
      } catch (reopen) {
        console.error('The database could not be opened again after a failed restore', reopen);
      }
    }
    throw failure;
  }
}
