import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  backupDay,
  backupFileName,
  backupsFolder,
  listBackups,
  openBackup,
  pruneBackups
} from './files';

// The automatic backups' folder (docs/SPEC.md §3, "Automatic backups"): naming, keeping the newest 7,
// and serving only its own files.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-backups-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const folder = () => mkdtempSync(join(dir, 'backups-'));
const day = (n: number) => `2026-12-${String(n).padStart(2, '0')}`;
const name = (n: number) => `coffee-nerd-automatic-backup-${day(n)}.db`;

describe('naming', () => {
  it('names a backup by the day in the administrator’s time zone', () => {
    // 23:30 UTC on 5 December is already 6 December in Copenhagen, still 5 December in New York.
    const at = Date.UTC(2026, 11, 5, 23, 30);
    expect(backupFileName(at, 'Europe/Copenhagen')).toBe(
      'coffee-nerd-automatic-backup-2026-12-06.db'
    );
    expect(backupFileName(at, 'America/New_York')).toBe(
      'coffee-nerd-automatic-backup-2026-12-05.db'
    );
  });

  it('knows only its own names', () => {
    expect(backupDay(name(6))).toBe('2026-12-06');
    for (const other of [
      'coffee-nerd-backup-2026-12-06.db',
      `${name(6)}.bak`,
      `x${name(6)}`,
      '../coffee-nerd.db',
      `../${name(6)}`,
      `backups/${name(6)}`,
      'coffee-nerd-automatic-backup-2026-12-6.db'
    ])
      expect(backupDay(other)).toBeNull();
  });

  it('keeps the backups beside the database, in backups/', () => {
    expect(backupsFolder('/data/coffee-nerd.db')).toBe('/data/backups');
  });
});

describe('keeping the newest 7', () => {
  it('lists newest first and deletes all but the newest 7 of its own files, nothing else', () => {
    const backups = folder();
    for (let n = 1; n <= 10; n++) writeFileSync(join(backups, name(n)), `backup ${n}`);
    const others = [
      'coffee-nerd-backup-2026-11-01.db',
      `${name(1)}.copy`,
      'notes.txt',
      '.coffee-nerd-automatic-backup.lock'
    ];
    for (const other of others) writeFileSync(join(backups, other), 'keep me');
    mkdirSync(join(backups, 'coffee-nerd-automatic-backup-2026-01-01.db'));
    // A temporary file a crash left.
    writeFileSync(
      join(backups, '.coffee-nerd-automatic-backup-0b9f6c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f.tmp'),
      'x'
    );

    expect(listBackups(backups).map((f) => f.day)).toEqual(
      [10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(day)
    );
    expect(pruneBackups(backups, day(10)).sort()).toEqual(
      [
        name(1),
        name(2),
        name(3),
        '.coffee-nerd-automatic-backup-0b9f6c1e-1a2b-4c3d-8e9f-0a1b2c3d4e5f.tmp'
      ].sort()
    );
    expect(readdirSync(backups).sort()).toEqual(
      [
        ...[4, 5, 6, 7, 8, 9, 10].map(name),
        ...others,
        'coffee-nerd-automatic-backup-2026-01-01.db'
      ].sort()
    );
    expect(listBackups(backups)[0]).toMatchObject({ name: name(10), size: 'backup 10'.length });
  });

  it('a backup named for a later day (a clock once wrong) is neither counted nor deleted', () => {
    const backups = folder();
    for (let n = 1; n <= 8; n++) writeFileSync(join(backups, name(n)), `backup ${n}`);
    writeFileSync(join(backups, 'coffee-nerd-automatic-backup-2030-01-01.db'), 'from the future');
    expect(listBackups(backups, day(8))[0]).toMatchObject({ day: '2030-01-01', future: true });
    expect(pruneBackups(backups, day(8))).toEqual([name(1)]);
    expect(readdirSync(backups)).toContain('coffee-nerd-automatic-backup-2030-01-01.db');
  });

  it('lists nothing before the folder exists', () => {
    expect(listBackups(join(dir, 'not-yet'))).toEqual([]);
  });
});

describe('serving a backup', () => {
  it('opens one of its own files', async () => {
    const backups = folder();
    writeFileSync(join(backups, name(6)), 'the backup');
    const opened = await openBackup(backups, name(6));
    expect(opened?.size).toBe('the backup'.length);
    expect(await opened?.file.readFile('utf8')).toBe('the backup');
    await opened?.file.close();
  });

  it('never opens anything else: a path, the database, a link out of the folder, a folder', async () => {
    const data = mkdtempSync(join(dir, 'data-'));
    writeFileSync(join(data, 'coffee-nerd.db'), 'every password hash');
    const backups = join(data, 'backups');
    mkdirSync(backups);
    symlinkSync(join(data, 'coffee-nerd.db'), join(backups, name(6)));
    mkdirSync(join(backups, name(5)));
    for (const asked of [
      '../coffee-nerd.db',
      'coffee-nerd.db',
      join(data, 'coffee-nerd.db'),
      `${name(4)}/../../coffee-nerd.db`,
      name(6),
      name(5),
      name(4)
    ])
      expect(await openBackup(backups, asked)).toBeNull();
    expect(listBackups(backups)).toEqual([]);
  });

  it('a FIFO with a backup’s name neither hangs the server nor is served', async () => {
    const backups = folder();
    execFileSync('mkfifo', [join(backups, name(6))]);
    expect(await openBackup(backups, name(6))).toBeNull();
    expect(listBackups(backups)).toEqual([]);
  });
});
