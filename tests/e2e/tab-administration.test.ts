import Database from 'better-sqlite3';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { hashPassword } from '../../src/lib/server/auth/password.js';
import { seededDatabase } from './installations';
import { fixClock, testNow } from './clock';

// Administration: only the administrator (the seeded "Demo") sees it in Settings and can open it. A
// second account, written straight into the database (adding one is in tab-accounts.test.ts), sees no section and
// gets 403 on the page and on the backup; the administrator then sees it listed. The administrator's pages are saved to screenshots/.
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);
const SECOND = { id: 'e2e-second-account', name: 'Bea', password: 'ristretto-at-noon' };

async function signIn(browser: Browser, name: string, password: string): Promise<Page> {
  const context = await browser.newContext();
  await fixClock(context);
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
  return page;
}

const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );

/** Bea, written straight into the database with a password of her own (adding one: tab-accounts.test.ts). */
async function addSecondAccount() {
  const db = new Database(DATABASE);
  try {
    const now = testNow() + 1000;
    const passwordHash = await hashPassword(SECOND.password);
    db.prepare(
      'insert into user (id, name, name_key, password_hash, created_at, updated_at) values (?, ?, ?, ?, ?, ?)'
    ).run(SECOND.id, SECOND.name, SECOND.name.toLowerCase(), passwordHash, now, now);
    db.prepare(
      "insert into user_settings (user_id, time_zone, created_at, updated_at) values (?, 'Europe/Copenhagen', ?, ?)"
    ).run(SECOND.id, now, now);
    db.prepare('insert into app_state (user_id, created_at, updated_at) values (?, ?, ?)').run(
      SECOND.id,
      now,
      now
    );
  } finally {
    db.close();
  }
}

test('the administrator opens Administration from Settings, sees the accounts and downloads the backup', async ({
  browser
}) => {
  const page = await signIn(browser, 'Demo', 'coffee-nerd');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Administration', level: 2 })).toBeVisible();
  const row = page.getByRole('link', { name: /^Accounts and backup/ });
  await expect(row).toContainText('Who uses this server, and a copy of it all');
  await settled(page);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'screenshots/Settings-administrator.png' });

  await row.click();
  await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeVisible();
  const accounts = page.getByRole('listitem');
  // Today's server: the one account, the administrator.
  await expect(accounts).toHaveCount(1);
  await expect(accounts.nth(0)).toHaveText(/Demo\s*You · Administrator/);
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('.cn-root')!].map(
      (el) => el.scrollHeight - el.clientHeight
    )
  );
  expect(overflow).toEqual([0, 0]);
  await settled(page);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'screenshots/Administration.png' });

  // "Download backup": the whole database, every account in it, without sign-ins.
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Download backup/ }).click()
  ]);
  expect(file.suggestedFilename()).toMatch(/^coffee-nerd-backup-\d{4}-\d{2}-\d{2}\.db$/);
  const backup = new Database(await file.path(), { readonly: true });
  const live = new Database(DATABASE, { readonly: true });
  try {
    const n = (db: Database.Database, table: string) =>
      db.prepare(`select count(*) as n from ${table}`).get();
    expect(n(backup, 'shot')).toEqual(n(live, 'shot'));
    expect(n(backup, 'user')).toEqual(n(live, 'user'));
    expect(n(backup, 'session')).toEqual({ n: 0 });
  } finally {
    backup.close();
    live.close();
  }
  await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeVisible();

  // Back leads to Settings.
  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

  // Offline, Administration is not on the phone, and says it needs a connection.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.context().setOffline(true);
  await page.getByRole('link', { name: /^Accounts and backup/ }).click();
  await expect(page.getByText('Administration needs a connection.')).toBeVisible();
  await page.context().setOffline(false);

  // Opened online, then offline: "Download backup" downloads nothing, the page stays and its
  // "Offline" line says why (the service worker answers the form, docs/SPEC.md §6).
  await page.goto('/settings/administration');
  await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.context().setOffline(true);
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: /^Download backup/ }).click();
  await expect(page.getByRole('status').filter({ hasText: /offline/i })).toHaveText(
    'You are offline. This needs a connection, so nothing was changed.'
  );
  await expect(page.getByRole('heading', { name: 'Administration', level: 1 })).toBeVisible();
  expect(downloaded).toBe(false);
  // Back online, it downloads again.
  await page.context().setOffline(false);
  const [again] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Download backup/ }).click()
  ]);
  expect(again.suggestedFilename()).toMatch(/^coffee-nerd-backup-\d{4}-\d{2}-\d{2}\.db$/);
  await page.context().close();
});

test('another account sees no Administration or backup and gets 403 on both', async ({
  browser
}) => {
  await addSecondAccount();
  const page = await signIn(browser, SECOND.name, SECOND.password);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your data', level: 2 })).toBeVisible();
  await expect(page.getByText('Administration')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Accounts/ })).toHaveCount(0);
  // No backup, which holds every account; Export everything holds this account's own data.
  await expect(page.getByRole('button', { name: /^Download backup/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Export everything/ })).toBeVisible();
  const origin = new URL(page.url()).origin;
  const backup = await page.request.post('/settings/backup', { headers: { origin } });
  expect(backup.status()).toBe(403);
  expect(backup.headers()['content-type']).not.toContain('sqlite');
  expect(await backup.text()).toContain(
    'Only the administrator can download the backup of this server.'
  );

  const response = await page.goto('/settings/administration');
  expect(response?.status()).toBe(403);
  await expect(page.getByText('Only the administrator can open this page.')).toBeVisible();
  // Its data is refused too.
  const data = await page.request.get('/settings/administration/__data.json');
  const body = await data.text();
  expect(body).not.toContain('Demo');
  // SvelteKit answers page data with 200 and the page's node as the error: no accounts in it.
  expect(JSON.parse(body)).toEqual({
    type: 'data',
    nodes: [
      null,
      {
        type: 'error',
        error: { status: 403, message: 'Only the administrator can open this page.' }
      }
    ]
  });
  await page.context().close();
});

test('the administrator sees the second account listed after its own', async ({ browser }) => {
  const page = await signIn(browser, 'Demo', 'coffee-nerd');
  await page.goto('/settings/administration');
  const accounts = page.getByRole('listitem');
  await expect(accounts).toHaveCount(2);
  await expect(accounts.nth(0)).toHaveText(/Demo\s*You · Administrator/);
  await expect(accounts.nth(1)).toHaveText(/Bea\s*Account/);
  await page.context().close();
});
