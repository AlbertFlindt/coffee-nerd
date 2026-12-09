import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import Database from 'better-sqlite3';
import { fixClock, openPage } from './clock';

// Restore a backup in the app (docs/SPEC.md §3, "Restore a backup"): on "Create your account" of this
// empty installation, then in Administration. The backups come from the installation with the seeded
// shot history ("Download backup"); the test only reads it.
test.describe.configure({ mode: 'serial' });

const SEEDED = 'http://localhost:4175';
const HERE = 'http://localhost:4177';
/** This installation's /data (playwright.config.ts). */
const DATA = 'test-results/e2e-restore';

/** Something read straight from a database file of this installation. */
function read<T>(file: string, query: string): T[] {
  const db = new Database(join(DATA, file), { readonly: true });
  try {
    return db.prepare(query).pluck().all() as T[];
  } finally {
    db.close();
  }
}
const accounts = (file = 'coffee-nerd.db') =>
  read<string>(file, 'select name from user order by name');

let backup: { name: string; buffer: Buffer };

async function signIn(page: Page, base = HERE) {
  await page.goto(`${base}/login`);
  await page.getByLabel('Name').fill('Demo');
  await page.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
}

test('on "Create your account", a backup brings back a whole server; its accounts sign in', async ({
  browser,
  page
}) => {
  const old = await openPage(browser);
  await signIn(old, SEEDED);
  await old.goto(`${SEEDED}/settings/administration`);
  const [download] = await Promise.all([
    old.waitForEvent('download'),
    old.getByRole('button', { name: /^Download backup/ }).click()
  ]);
  backup = { name: download.suggestedFilename(), buffer: readFileSync(await download.path()) };
  await old.close();

  await fixClock(page.context());
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  const choice = page.getByRole('radiogroup', { name: 'How to start' });
  await choice.getByRole('radio', { name: 'Restore backup' }).click();
  // Every choice fits on one line at the reference width.
  for (const radio of await choice.getByRole('radio').all())
    expect(
      await radio.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
      })
    ).toBe(1);
  // The backup's accounts and passwords apply: no name or password is asked for.
  await expect(page.getByLabel('Name')).toHaveCount(0);

  // A file that is not a backup changes nothing and says why.
  await page.getByLabel('Backup file').setInputFiles({
    name: 'notes.db',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a database')
  });
  await page.getByRole('button', { name: 'Restore backup' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'This file is not a Coffee Nerd backup. Choose the file "Download backup" saved.'
  );
  await expect(choice.getByRole('radio', { name: 'Restore backup' })).toBeChecked();

  await page.getByLabel('Backup file').setInputFiles({
    name: backup.name,
    mimeType: 'application/vnd.sqlite3',
    buffer: backup.buffer
  });
  await expect(page.getByText(backup.name)).toBeVisible();
  // A new file chosen: the earlier problem line goes.
  await expect(page.getByRole('alert')).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'screenshots/RestoreBackup-first-run.png' });
  await page.getByRole('button', { name: 'Restore backup' }).click();

  await expect(page).toHaveURL(/\/login\?restored$/);
  await expect(
    page.getByText('The backup is restored. Sign in with an account from it.')
  ).toBeVisible();
  await page.screenshot({ path: 'screenshots/RestoreBackup-sign-in.png' });
  await page.getByLabel('Name').fill('Demo');
  await page.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  // The journal came with it, every shot of the backup (the seeded history, 200 and more).
  const inBackup = new Database(backup.buffer);
  const shots = inBackup.prepare('select count(*) from shot').pluck().get() as number;
  inBackup.close();
  expect(shots).toBeGreaterThan(200);
  expect(read<number>('coffee-nerd.db', 'select count(*) from shot')).toEqual([shots]);
  // "Create your account" is gone: the server has its accounts.
  await page.context().clearCookies();
  await page.goto('/welcome');
  await expect(page).toHaveURL(/\/login$/);
});

test('in Administration, after a confirmation: the current data is kept and every device is signed out', async ({
  browser,
  page
}) => {
  await fixClock(page.context());
  await signIn(page);
  // A second device, signed in too.
  const other = await openPage(browser);
  await signIn(other);
  const kept = () => readdirSync(DATA).filter((f) => f.startsWith('coffee-nerd-before-restore-'));
  const keptBefore = kept();

  // Something the backup does not have: an account added since.
  await page.goto('/settings/administration');
  await page.getByLabel('Name').fill('Eve');
  await page.getByRole('button', { name: 'Add an account' }).click();
  await expect(page.getByText('One-time password for Eve')).toBeVisible();
  await page.getByRole('link', { name: 'Done' }).click();
  expect(accounts()).toEqual(['Demo', 'Eve']);
  await page.getByLabel('Restore a backup').scrollIntoViewIfNeeded();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'screenshots/RestoreBackup-administration.png' });

  await page.getByLabel('Restore a backup').setInputFiles({
    name: backup.name,
    mimeType: 'application/vnd.sqlite3',
    buffer: backup.buffer
  });
  const dialog = page.getByRole('dialog', { name: 'Restore a backup' });
  await expect(dialog.getByRole('heading', { name: 'Restore this backup?' })).toBeVisible();
  await expect(dialog).toContainText(`Everything on this server is replaced by ${backup.name}`);
  // The replacing choice is the muted-red one.
  await expect(dialog.getByRole('button', { name: 'Restore backup' })).toHaveClass(/cn-btn-danger/);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );
  await page.screenshot({ path: 'screenshots/RestoreBackup-confirm.png' });

  // "Keep it" changes nothing.
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(dialog).toHaveCount(0);
  expect(kept()).toEqual(keptBefore);
  expect(accounts()).toEqual(['Demo', 'Eve']);

  await page.getByLabel('Restore a backup').setInputFiles({
    name: backup.name,
    mimeType: 'application/vnd.sqlite3',
    buffer: backup.buffer
  });
  await dialog.getByRole('button', { name: 'Restore backup' }).click();
  await expect(page).toHaveURL(/\/login\?restored$/);
  expect(accounts()).toEqual(['Demo']);
  // The earlier database is kept beside it, Eve and all.
  const keptNow = kept().filter((f) => !keptBefore.includes(f));
  expect(keptNow).toHaveLength(1);
  expect(accounts(keptNow[0])).toEqual(['Demo', 'Eve']);

  // The other device is signed out too.
  await other.goto(`${HERE}/settings`);
  await expect(other).toHaveURL(/\/login$/);
  await other.close();
  // The backup's account signs in.
  await signIn(page);
});

test('automatic backups are listed in Administration, to download or restore', async ({ page }) => {
  // Two nights' backups in this installation's backups folder, as the server writes them (its
  // scheduler is tested in src/lib/server/backups; it runs at night and on a start a day later).
  const folder = join(DATA, 'backups');
  mkdirSync(folder, { recursive: true });
  for (const day of ['2026-12-04', '2026-12-05'])
    writeFileSync(join(folder, `coffee-nerd-automatic-backup-${day}.db`), backup.buffer);
  // Not one of its own: never listed.
  writeFileSync(join(folder, 'notes.txt'), 'the operator’s');

  await fixClock(page.context());
  await signIn(page);
  await page.goto('/settings/administration');
  await page.getByLabel('Name').fill('Eve');
  await page.getByRole('button', { name: 'Add an account' }).click();
  await page.getByRole('link', { name: 'Done' }).click();
  expect(accounts()).toEqual(['Demo', 'Eve']);

  const row = page.getByRole('button', { name: /^Automatic backups/ });
  await expect(row).toContainText(/2 kept · next \w+day \d+ \w+ at 03:00/);
  await row.click();
  const list = page.getByRole('dialog', { name: 'Automatic backups' });
  await expect(list.getByRole('button', { name: /day \d/ })).toHaveText([
    /Saturday 5 December\s*\d\d:\d\d · \d+(\.\d)? (KB|MB)/,
    /Friday 4 December/
  ]);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );
  await page.screenshot({ path: 'screenshots/AutomaticBackups-list.png' });

  await list.getByRole('button', { name: /Saturday 5 December/ }).click();
  const one = page.getByRole('dialog', { name: 'Backup of Saturday 5 December' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    one.getByRole('button', { name: 'Download' }).click()
  ]);
  expect(download.suggestedFilename()).toBe('coffee-nerd-automatic-backup-2026-12-05.db');
  expect(readFileSync(await download.path())).toEqual(backup.buffer);
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );
  await page.screenshot({ path: 'screenshots/AutomaticBackups-backup.png' });

  await one.getByRole('button', { name: 'Restore this backup' }).click();
  const confirm = page.getByRole('dialog', { name: 'Restore a backup' });
  await expect(confirm).toContainText(
    'Everything on this server is replaced by the backup of Saturday 5 December'
  );
  await expect(confirm.getByRole('button', { name: 'Restore backup' })).toHaveClass(
    /cn-btn-danger/
  );
  await confirm.getByRole('button', { name: 'Restore backup' }).click();
  await expect(page).toHaveURL(/\/login\?restored$/);
  expect(accounts()).toEqual(['Demo']);
  // The backups stay; the operator's file is untouched.
  expect(readdirSync(folder).sort()).toEqual([
    'coffee-nerd-automatic-backup-2026-12-04.db',
    'coffee-nerd-automatic-backup-2026-12-05.db',
    'notes.txt'
  ]);
});
