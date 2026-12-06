// The automatic backups' folder (docs/SPEC.md §3, "Automatic backups"): `backups/` beside the database
// (/data/backups in the Docker image). Files are named by the day they were made in the administrator's
// time zone; only files with exactly that name are ever listed, served or deleted, so anything else an
// operator puts in the folder is left alone.
import { constants, type Stats } from 'node:fs';
import { closeSync, fsyncSync, lstatSync, openSync, readdirSync, rmSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { localDate } from '../../domain/bean';

/** How many automatic backups are kept: the newest, one per day. */
export const KEEP = 7;

const NAME = /^coffee-nerd-automatic-backup-(\d{4}-\d{2}-\d{2})\.db$/;
/** A backup being written; one left by a crash is deleted by the next run. */
export const TEMPORARY = /^\.coffee-nerd-automatic-backup-[0-9a-f-]{36}\.tmp$/;
/** Held while one process writes a backup, so two never write at once. */
export const LOCK = '.coffee-nerd-automatic-backup.lock';

/** `backups/` in the database's folder. */
export const backupsFolder = (databasePath: string) => join(dirname(databasePath), 'backups');

/** "coffee-nerd-automatic-backup-2026-12-06.db": the day `now` is in `timeZone`. */
export const backupFileName = (now: number, timeZone: string) =>
  `coffee-nerd-automatic-backup-${localDate(now, timeZone)}.db`;

/** The day ("2026-12-06") an automatic backup's name says, or null for any other name. */
export function backupDay(name: string): string | null {
  return NAME.exec(name)?.[1] ?? null;
}

export type BackupFile = {
  name: string;
  day: string;
  size: number;
  madeAt: number;
  /** Named for a day after `today` (a clock that was wrong): never counted among the newest. */
  future: boolean;
};

/**
 * The automatic backups in `folder`, newest first; none when the folder does not exist yet. With
 * `today` ("2026-12-06", the administrator's day), one named for a later day is marked `future`.
 */
export function listBackups(folder: string, today?: string): BackupFile[] {
  let names: string[];
  try {
    names = readdirSync(folder);
  } catch (problem) {
    if ((problem as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw problem;
  }
  const files: BackupFile[] = [];
  for (const name of names) {
    const day = backupDay(name);
    if (!day) continue;
    // A link is never listed (nor served: openBackup does not follow one).
    const stats: Stats | undefined = lstatSync(join(folder, name), { throwIfNoEntry: false });
    if (stats?.isFile())
      files.push({
        name,
        day,
        size: stats.size,
        madeAt: stats.mtimeMs,
        future: today !== undefined && day > today
      });
  }
  return files.sort((a, b) => (a.day < b.day ? 1 : a.day > b.day ? -1 : 0));
}

/**
 * Deletes all but the newest `keep` automatic backups up to `today`, and temporary files a crash left
 * (call it while holding the lock, so no other run is writing one). A backup named for a later day is
 * neither counted nor deleted: a clock once set wrong must not push out the real ones. Nothing else in
 * the folder is touched. Returns the names deleted.
 */
export function pruneBackups(folder: string, today: string, keep = KEEP): string[] {
  const removed = listBackups(folder, today)
    .filter((file) => !file.future)
    .slice(keep)
    .map((file) => file.name);
  for (const name of readdirSync(folder)) if (TEMPORARY.test(name)) removed.push(name);
  for (const name of removed) rmSync(join(folder, name), { force: true });
  return removed;
}

/**
 * Opens the automatic backup `name` in `folder` for reading, or null when `name` is not exactly an
 * automatic backup's name (so never a path: no "/", no ".."), is missing, or is not a plain file (a
 * link is not followed, and a FIFO or device does not hold the open: O_NONBLOCK, then fstat).
 */
export async function openBackup(
  folder: string,
  name: string
): Promise<{ file: FileHandle; size: number } | null> {
  if (!backupDay(name)) return null;
  let file: FileHandle;
  try {
    file = await open(
      join(folder, name),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
    );
  } catch {
    return null;
  }
  const stats = await file.stat();
  if (!stats.isFile()) {
    await file.close();
    return null;
  }
  return { file, size: stats.size };
}

/** Makes a rename in `folder` survive a power cut, where the file system allows it. */
export function syncFolder(folder: string): void {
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
