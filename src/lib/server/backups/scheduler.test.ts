import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  utimesSync,
  writeFileSync
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { hostname, tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createSession } from '../auth/session';
import { openDatabase, type Db } from '../db/client';
import { seedReferenceSetup } from '../db/seed';
import { LOCK } from './files';
import { AutomaticBackups, nextNightly, problemText, START_DELAY, type Clock } from './scheduler';

// Automatic backups (docs/SPEC.md §3, "Automatic backups"): when they run, that they never run twice
// at once, and that a failure is kept for Administration instead of stopping the server.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-automatic-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;

/** A clock the test moves by hand; due timers run in order of their time. */
class TestClock implements Clock {
  private timers: { at: number; run: () => void; id: number }[] = [];
  private ids = 0;
  constructor(public time: number) {}
  now = () => this.time;
  setTimeout = (run: () => void, ms: number) => {
    const id = ++this.ids;
    this.timers.push({ at: this.time + ms, run, id });
    return id;
  };
  clearTimeout = (id: unknown) => {
    this.timers = this.timers.filter((t) => t.id !== id);
  };
  /** Moves to `to`, running each timer that falls due on the way (and what it schedules). */
  async moveTo(to: number, backups: AutomaticBackups) {
    for (;;) {
      const due = this.timers.filter((t) => t.at <= to).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      this.timers = this.timers.filter((t) => t !== due);
      this.time = Math.max(this.time, due.at);
      due.run();
      await backups.idle();
      await Promise.resolve();
    }
    this.time = to;
  }
}

/** A server folder (as /data) with its database and one administrator in `timeZone`. */
function server(timeZone = 'Europe/Copenhagen', accounts = true) {
  const data = mkdtempSync(join(dir, 'data-'));
  const db = openDatabase(join(data, 'coffee-nerd.db'));
  if (accounts) {
    seedReferenceSetup(db, { now: Date.UTC(2026, 0, 1), name: 'Albert', passwordHash: 'x' });
    db.$client.prepare('update user_settings set time_zone = ?').run(timeZone);
  }
  return { db, folder: join(data, 'backups') };
}

const quiet = { error: vi.fn(), info: vi.fn() };
const files = (folder: string) => (existsSync(folder) ? readdirSync(folder).sort() : []);
const backupName = (day: string) => `coffee-nerd-automatic-backup-${day}.db`;

function scheduler(db: Db, folder: string, clock: Clock) {
  return new AutomaticBackups({ clock, db: () => db, folder, log: quiet });
}

describe('when the nightly backup runs', () => {
  it('at 03:00 on the administrator’s clock, the next one after now', () => {
    const tz = 'Europe/Copenhagen';
    // 10:00 UTC (11:00 in Copenhagen): tomorrow at 03:00, which is 02:00 UTC in winter.
    expect(nextNightly(Date.UTC(2026, 11, 6, 10), tz)).toBe(Date.UTC(2026, 11, 7, 2));
    // 01:59 UTC is 02:59 in Copenhagen: in a minute.
    expect(nextNightly(Date.UTC(2026, 11, 6, 1, 59), tz)).toBe(Date.UTC(2026, 11, 6, 2));
    // Exactly at 03:00 it is the next night's.
    expect(nextNightly(Date.UTC(2026, 11, 6, 2), tz)).toBe(Date.UTC(2026, 11, 7, 2));
    // Summer time: 03:00 is 01:00 UTC.
    expect(nextNightly(Date.UTC(2026, 6, 1, 12), tz)).toBe(Date.UTC(2026, 6, 2, 1));
    // The night the clocks go forward (2:00 → 3:00 on 28 March 2027) and back (3:00 → 2:00 on 25 October 2026).
    expect(nextNightly(Date.UTC(2027, 2, 27, 12), tz)).toBe(Date.UTC(2027, 2, 28, 1));
    expect(nextNightly(Date.UTC(2026, 9, 24, 12), tz)).toBe(Date.UTC(2026, 9, 25, 2));
    expect(nextNightly(Date.UTC(2026, 11, 6, 10), 'America/New_York')).toBe(
      Date.UTC(2026, 11, 7, 8)
    );
  });

  it('an hour the clocks skip still runs that night, an hour later', () => {
    // 2:00 does not exist in New York on 14 March 2027.
    const at = nextNightly(Date.UTC(2027, 2, 13, 18), 'America/New_York', 2);
    expect(at).toBe(Date.UTC(2027, 2, 14, 7));
  });

  it('runs soon after start when there is no backup yet, then every night; the newest 7 are kept', async () => {
    const { db, folder } = server();
    createSession(db, db.$client.prepare('select id from user').pluck().get() as string, 0);
    const clock = new TestClock(Date.UTC(2026, 11, 6, 10));
    const backups = scheduler(db, folder, clock);
    backups.start();
    expect(files(folder)).toEqual([]);

    await clock.moveTo(clock.time + START_DELAY, backups);
    expect(files(folder)).toEqual([backupName('2026-12-06')]);
    const copy = new Database(join(folder, backupName('2026-12-06')), { readonly: true });
    expect(copy.pragma('integrity_check', { simple: true })).toBe('ok');
    // Like "Download backup": every account, no sign-ins.
    expect(copy.prepare('select name from user').pluck().all()).toEqual(['Albert']);
    expect(copy.prepare('select count(*) from session').pluck().get()).toBe(0);
    copy.close();

    // Nothing more until 03:00.
    await clock.moveTo(Date.UTC(2026, 11, 7, 1, 59), backups);
    expect(files(folder)).toHaveLength(1);
    await clock.moveTo(Date.UTC(2026, 11, 7, 2), backups);
    expect(files(folder)).toEqual([backupName('2026-12-06'), backupName('2026-12-07')]);

    await clock.moveTo(Date.UTC(2026, 11, 16, 12), backups);
    expect(files(folder)).toEqual(
      ['10', '11', '12', '13', '14', '15', '16'].map((d) => backupName(`2026-12-${d}`))
    );
    backups.stop();
  });

  it('does not run at start when the newest backup is less than a day old', async () => {
    const { db, folder } = server();
    const clock = new TestClock(Date.UTC(2026, 11, 6, 10));
    const first = scheduler(db, folder, clock);
    expect(await first.run()).toBe('written');

    clock.time += 23 * HOUR;
    const again = scheduler(db, folder, clock);
    again.start();
    await clock.moveTo(clock.time + START_DELAY + MINUTE, again);
    expect(files(folder)).toEqual([backupName('2026-12-06')]);
    again.stop();

    // A day later it does.
    clock.time += 2 * HOUR;
    const later = scheduler(db, folder, clock);
    later.start();
    await clock.moveTo(clock.time + START_DELAY, later);
    expect(files(folder)).toEqual([backupName('2026-12-06'), backupName('2026-12-07')]);
    later.stop();
  });

  it('makes nothing before the first account exists, not even soon after start', async () => {
    const { db, folder } = server('UTC', false);
    const clock = new TestClock(Date.UTC(2026, 11, 6, 10));
    const backups = scheduler(db, folder, clock);
    backups.start();
    // The first account is made (or a backup restored) within the start's delay.
    seedReferenceSetup(db, { now: Date.UTC(2026, 0, 1), name: 'Albert', passwordHash: 'x' });
    await clock.moveTo(clock.time + START_DELAY, backups);
    expect(files(folder)).toEqual([]);
    backups.stop();

    const empty = server('UTC', false);
    const never = scheduler(empty.db, empty.folder, clock);
    expect(await never.run()).toBe('skipped');
    expect(never.status().nextAt).toBeNull();
    expect(files(empty.folder)).toEqual([]);
  });
});

describe('a time zone this runtime does not know', () => {
  it('counts as UTC: start, the nightly run and the next run all go on', async () => {
    const { db, folder } = server('Mars/Olympus_Mons');
    const clock = new TestClock(Date.UTC(2026, 11, 6, 10));
    const backups = scheduler(db, folder, clock);
    backups.start();
    expect(backups.status()).toMatchObject({ timeZone: 'UTC', nextAt: Date.UTC(2026, 11, 7, 3) });
    await clock.moveTo(clock.time + START_DELAY, backups);
    await clock.moveTo(Date.UTC(2026, 11, 7, 3), backups);
    expect(files(folder)).toEqual([backupName('2026-12-06'), backupName('2026-12-07')]);
    // Still scheduled for the night after.
    await clock.moveTo(Date.UTC(2026, 11, 8, 3), backups);
    expect(files(folder)).toHaveLength(3);
    backups.stop();
  });
});

describe('never twice at once', () => {
  it('a second run while one is writing does nothing', async () => {
    const { db, folder } = server();
    const backups = scheduler(db, folder, new TestClock(Date.UTC(2026, 11, 6, 10)));
    const [one, two] = await Promise.all([backups.run(), backups.run()]);
    expect([one, two]).toEqual(['written', 'skipped']);
    expect(files(folder)).toEqual([backupName('2026-12-06')]);
  });

  it('another process holding the folder’s lock: skipped; a lock left over an hour ago is taken over', async () => {
    const { db, folder } = server();
    const clock = new TestClock(Date.now());
    const backups = scheduler(db, folder, clock);
    expect(await backups.run()).toBe('written');
    // Another machine's process (a second container on the same volume), started a minute ago.
    writeFileSync(join(folder, LOCK), `4242 another-host token ${new Date().toISOString()}\n`);
    rmSync(
      join(
        folder,
        readdirSync(folder).find((f) => f.endsWith('.db'))!
      )
    );
    expect(await backups.run()).toBe('skipped');
    expect(files(folder)).toEqual([LOCK]);
    // Administration says why nothing was written; the lock is someone else's, so it stays.
    expect(backups.status().lastSkipped).toBe(clock.time);

    const anHourAgo = new Date(Date.now() - 2 * HOUR);
    utimesSync(join(folder, LOCK), anHourAgo, anHourAgo);
    expect(await backups.run()).toBe('written');
    // The lock is gone after the run.
    expect(files(folder).filter((f) => f.startsWith('.'))).toEqual([]);
    expect(
      readFileSync(join(folder, files(folder)[0]))
        .subarray(0, 15)
        .toString()
    ).toBe('SQLite format 3');
    expect(backups.status().lastSkipped).toBeNull();
  });

  it('a lock from this machine whose process stopped, or from this pid before a restart, is taken over', async () => {
    const { db, folder } = server();
    const backups = scheduler(db, folder, new TestClock(Date.now()));
    expect(await backups.run()).toBe('written');
    const dead = spawnSync('true').pid!;
    for (const pid of [dead, process.pid]) {
      writeFileSync(join(folder, LOCK), `${pid} ${hostname()} token ${new Date().toISOString()}\n`);
      expect(await backups.run()).toBe('written');
      expect(existsSync(join(folder, LOCK))).toBe(false);
    }
    // A running process on this machine holds it: skipped, and its lock stays.
    writeFileSync(join(folder, LOCK), `${process.ppid} ${hostname()} token now\n`);
    expect(await backups.run()).toBe('skipped');
    expect(existsSync(join(folder, LOCK))).toBe(true);
  });
});

describe('a failed backup', () => {
  it('is kept for Administration and logged, the server goes on, and the next night tries again', async () => {
    const { db, folder } = server();
    // The backups folder cannot be made: a file has its name.
    writeFileSync(folder, 'in the way');
    const clock = new TestClock(Date.UTC(2026, 11, 6, 10));
    const backups = scheduler(db, folder, clock);
    backups.start();
    await clock.moveTo(clock.time + START_DELAY, backups);
    expect(backups.status().lastProblem).toEqual({
      at: Date.UTC(2026, 11, 6, 10) + START_DELAY,
      message: 'It could not be written; the server’s log says why.'
    });
    expect(quiet.error).toHaveBeenCalled();

    rmSync(folder);
    await clock.moveTo(Date.UTC(2026, 11, 7, 2), backups);
    expect(files(folder)).toEqual([backupName('2026-12-07')]);
    expect(backups.status().lastProblem).toBeNull();
    backups.stop();
  });

  it('says plainly when the disk is full or the folder may not be written', () => {
    expect(problemText(Object.assign(new Error(), { code: 'ENOSPC' }))).toBe('The disk is full.');
    expect(problemText(Object.assign(new Error(), { code: 'SQLITE_FULL' }))).toBe(
      'The disk is full.'
    );
    expect(problemText(Object.assign(new Error(), { code: 'EACCES' }))).toBe(
      'The server may not write to the backups folder.'
    );
  });
});
