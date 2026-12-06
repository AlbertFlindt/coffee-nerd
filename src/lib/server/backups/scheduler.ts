// Automatic backups (docs/SPEC.md §3, "Automatic backups"): every night at 03:00 in the administrator's
// time zone, and once soon after the server starts when the newest is older than a day, the database is
// written into backups/ beside it the way "Download backup" makes it (no sign-ins), under a temporary
// name first, then renamed; the newest 7 are kept. It runs in the server process, never in Vitest or the
// build (hooks.server.ts starts it). A failure (a full disk) is logged and shown in Administration; the
// server goes on and tries again the next night.
import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from 'node:fs';
import { hostname } from 'node:os';
import { open, rename, rm, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { asc, eq } from 'drizzle-orm';
import { dateTimeFormat } from '../../domain/intl';
import { localDate } from '../../domain/bean';
import type { Db } from '../db/client';
import { backupDatabase } from '../db/export';
import { validTimeZone } from '../auth/account';
import { user, userSettings } from '../db/schema';
import { backupFileName, LOCK, listBackups, pruneBackups, syncFolder } from './files';

/** The hour on the administrator's clock when the nightly backup runs. */
export const NIGHTLY_HOUR = 3;
/** A run at start waits this long, so starting the server is not slowed by it. */
export const START_DELAY = 30_000;
const DAY = 24 * 60 * 60 * 1000;
/** A lock older than this was left by a process that stopped while writing. */
const STALE_LOCK = 60 * 60 * 1000;
/** setTimeout's longest wait (about 24.8 days). */
const LONGEST_WAIT = 2 ** 31 - 1;
/** When scheduling itself failed, it tries again this much later. */
const RETRY = 60 * 60 * 1000;

/** Time, injectable so tests can move it. */
export type Clock = {
  now(): number;
  setTimeout(run: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
};

export const systemClock: Clock = {
  now: () => Date.now(),
  setTimeout: (run, ms) => setTimeout(run, ms).unref(),
  clearTimeout: (timer) => clearTimeout(timer as NodeJS.Timeout)
};

/** The wall-clock time `at` shows in `timeZone`, written as if it were UTC (seconds, no milliseconds). */
function wallClock(at: number, timeZone: string): number {
  const parts = Object.fromEntries(
    dateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    })
      .formatToParts(at)
      .map((part) => [part.type, Number(part.value)])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

/** The instant `hour`:00 on the given day in `timeZone` (on a day the clocks skip it, the hour after). */
function atLocalHour(year: number, month: number, day: number, hour: number, timeZone: string) {
  const wanted = Date.UTC(year, month - 1, day, hour);
  const offset = (at: number) => wallClock(at, timeZone) - Math.floor(at / 1000) * 1000;
  // The offset before and after a change of clocks: one of the two answers shows `hour`:00.
  const first = wanted - offset(wanted);
  const second = wanted - offset(first);
  const shows = [first, second].filter((at) => wallClock(at, timeZone) === wanted);
  return shows.length > 0 ? Math.min(...shows) : Math.max(first, second);
}

/** The next time after `now` that the clock in `timeZone` shows `hour`:00. */
export function nextNightly(now: number, timeZone: string, hour = NIGHTLY_HOUR): number {
  const [year, month, day] = localDate(now, timeZone).split('-').map(Number);
  for (let add = 0; ; add++) {
    const at = atLocalHour(year, month, day + add, hour, timeZone);
    if (at > now) return at;
  }
}

/** The (valid) time zone of the administrator (the oldest, as the migration chose), or null with no account yet. */
export function administratorTimeZone(db: Db): string | null {
  const row = db
    .select({ timeZone: userSettings.timeZone })
    .from(user)
    .leftJoin(userSettings, eq(userSettings.userId, user.id))
    .where(eq(user.isAdmin, true))
    .orderBy(asc(user.createdAt), asc(user.id))
    .get();
  // A zone this runtime does not know (from a restored backup, or another ICU) counts as UTC, as
  // everywhere else in the app: an unknown zone must never stop the scheduler or Administration.
  return row ? validTimeZone(row.timeZone ?? 'UTC') : null;
}

/** What Administration says about a failed run; the log has the details. */
export function problemText(problem: unknown): string {
  const code = (problem as NodeJS.ErrnoException | null)?.code;
  if (code === 'ENOSPC' || code === 'EDQUOT' || code === 'SQLITE_FULL') return 'The disk is full.';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS')
    return 'The server may not write to the backups folder.';
  return 'It could not be written; the server’s log says why.';
}

export type RunResult = 'written' | 'skipped' | 'failed';

export type AutomaticBackupStatus = {
  /** When the next nightly backup runs; null with no account (nothing to back up). */
  nextAt: number | null;
  timeZone: string;
  lastProblem: { at: number; message: string } | null;
  /** A run that wrote nothing because another server process held the folder's lock. */
  lastSkipped: number | null;
};

/** Whether process `pid` runs on this machine (EPERM: it runs, as another user). */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (problem) {
    return (problem as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/**
 * Whether a lock file's holder has stopped: older than an hour; or written on this machine by a
 * process that no longer runs, or by this process's own pid (a previous start of this container: a
 * run of this process never overlaps another, run() sees to that).
 */
function isStale(content: string, since: number, now: number): boolean {
  if (now - since >= STALE_LOCK) return true;
  const [pid, host] = content.split(' ');
  if (host !== hostname() || !/^\d+$/.test(pid)) return false;
  return Number(pid) === process.pid || !isRunning(Number(pid));
}

/**
 * Takes the lock file (pid, host, a token and the start time in it), or returns null when another
 * process holds it. Releasing removes the file only while it is still this run's (same token).
 */
function takeLock(folder: string, now: number): (() => void) | null {
  const path = join(folder, LOCK);
  const content = `${process.pid} ${hostname()} ${randomUUID()} ${new Date(now).toISOString()}\n`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = openSync(path, 'wx', 0o600);
      writeSync(fd, content);
      closeSync(fd);
      return () => {
        try {
          if (readFileSync(path, 'utf8') === content) rmSync(path, { force: true });
        } catch {
          // Gone already: nothing to release.
        }
      };
    } catch (problem) {
      if ((problem as NodeJS.ErrnoException).code !== 'EEXIST') throw problem;
      let held: string;
      try {
        held = readFileSync(path, 'utf8');
      } catch {
        continue; // Released in between: try again.
      }
      const since = statSync(path, { throwIfNoEntry: false })?.mtimeMs ?? now;
      if (!isStale(held, since, now)) return null;
      rmSync(path, { force: true });
    }
  }
  return null;
}

export class AutomaticBackups {
  private timer: unknown = null;
  private soon: unknown = null;
  private running: Promise<RunResult> | null = null;
  private lastProblem: { at: number; message: string } | null = null;
  private lastSkipped: number | null = null;

  constructor(
    private readonly deps: {
      clock: Clock;
      /** The app's database as it is now (a restore replaces the connection). */
      db: () => Db;
      folder: string;
      log?: Pick<Console, 'error' | 'info'>;
    }
  ) {}

  private get log() {
    return this.deps.log ?? console;
  }

  /** Schedules the nightly run, and one soon if the newest backup is older than a day (or missing). */
  start(): void {
    this.scheduleNightly();
    // Before the first account there is nothing to back up: the first night's run makes the first.
    if (!this.safely(() => administratorTimeZone(this.deps.db()))) return;
    const now = this.deps.clock.now();
    const timeZone = this.safely(() => administratorTimeZone(this.deps.db())) ?? 'UTC';
    // The newest made up to now: one named for a later day, or made "later", proves nothing.
    const newest = this.safely(
      () =>
        listBackups(this.deps.folder, localDate(now, timeZone)).find(
          (file) => !file.future && file.madeAt <= now
        )?.madeAt ?? null
    );
    // Unreadable folder: try, so the problem shows in Administration.
    if (newest == null || now - newest >= DAY)
      this.soon = this.deps.clock.setTimeout(() => void this.run(), START_DELAY);
  }

  stop(): void {
    for (const timer of [this.timer, this.soon])
      if (timer !== null) this.deps.clock.clearTimeout(timer);
    this.timer = this.soon = null;
  }

  status(): AutomaticBackupStatus {
    const now = this.deps.clock.now();
    const timeZone = this.safely(() => administratorTimeZone(this.deps.db())) ?? null;
    return {
      nextAt: timeZone ? (this.safely(() => nextNightly(now, timeZone)) ?? null) : null,
      timeZone: timeZone ?? 'UTC',
      lastProblem: this.lastProblem,
      lastSkipped: this.lastSkipped
    };
  }

  /** Runs `read`, logging instead of throwing; undefined when it failed. */
  private safely<T>(read: () => T): T | undefined {
    try {
      return read();
    } catch (problem) {
      this.log.error('Automatic backups:', problem);
      return undefined;
    }
  }

  /** Sets the timer for the next 03:00. Never throws: if that fails, it tries again in an hour. */
  private scheduleNightly(): void {
    const { clock } = this.deps;
    const now = clock.now();
    let at: number;
    try {
      const timeZone = this.safely(() => administratorTimeZone(this.deps.db())) ?? 'UTC';
      at = nextNightly(now, timeZone);
    } catch (problem) {
      this.log.error('Automatic backups could not be scheduled; trying again in an hour:', problem);
      at = now + RETRY;
    }
    this.timer = clock.setTimeout(
      () => {
        // Woken early (the wait was capped, or the clock was set back): wait again.
        if (clock.now() < at) return this.scheduleNightly();
        void this.run().finally(() => this.scheduleNightly());
      },
      Math.min(at - now, LONGEST_WAIT)
    );
  }

  /**
   * Writes one backup now. Never twice at once: a run while one is going returns 'skipped', as does a
   * run while another process holds the folder's lock. Never throws.
   */
  run(): Promise<RunResult> {
    if (this.running) return Promise.resolve('skipped');
    const running = this.write().finally(() => (this.running = null));
    this.running = running;
    return running;
  }

  /** The run going on, for tests. */
  idle(): Promise<unknown> {
    return this.running ?? Promise.resolve();
  }

  private async write(): Promise<RunResult> {
    const { clock, folder } = this.deps;
    const now = clock.now();
    let release: (() => void) | null = null;
    let temporary: string | null = null;
    try {
      const db = this.deps.db();
      const timeZone = administratorTimeZone(db);
      // Before the first account there is nothing to keep.
      if (!timeZone) return 'skipped';
      mkdirSync(folder, { recursive: true, mode: 0o700 });
      release = takeLock(folder, now);
      if (!release) {
        this.lastSkipped = now;
        this.log.info('Automatic backup skipped: another server process is writing one.');
        return 'skipped';
      }

      const started = performance.now();
      // A consistent copy without sign-ins, as "Download backup" makes it. Synchronous: the one part
      // that holds up requests (tens of milliseconds for a large journal); writing the file is not.
      const bytes = backupDatabase(db);
      const copied = performance.now() - started;
      temporary = join(folder, `.coffee-nerd-automatic-backup-${randomUUID()}.tmp`);
      const file = await open(temporary, 'wx', 0o600);
      try {
        await file.writeFile(bytes);
        await file.sync();
      } finally {
        await file.close();
      }
      const name = backupFileName(now, timeZone);
      await rename(temporary, join(folder, name));
      temporary = null;
      // Made "now" on the scheduler's clock: the age the next start compares.
      await utimes(join(folder, name), now / 1000, now / 1000);
      syncFolder(folder);
      pruneBackups(folder, localDate(now, timeZone));
      this.lastProblem = null;
      this.lastSkipped = null;
      this.log.info(
        `Automatic backup ${name} written (${bytes.length} bytes; copying took ${Math.round(copied)} ms).`
      );
      return 'written';
    } catch (problem) {
      this.log.error('The automatic backup failed:', problem);
      this.lastProblem = { at: now, message: problemText(problem) };
      if (temporary) await rm(temporary, { force: true }).catch(() => {});
      return 'failed';
    } finally {
      release?.();
    }
  }
}
