import Database from 'better-sqlite3';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { hashPassword } from '../../src/lib/server/auth/password.js';
import { seededDatabase } from './installations';
import { fixClock, testNow } from './clock';

// Administration: only the administrator (the seeded "Demo") sees it in Settings and can open it. A
// second account, written straight into the database as no screen adds one yet, sees no section and
// gets 403; the administrator then sees it listed. The administrator's pages are saved to screenshots/.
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
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

/** Bea, written straight into the database: no screen adds an account yet. */
async function addSecondAccount() {
  const db = new Database(DATABASE);
  try {
    const now = testNow() + 1000;
    const passwordHash = await hashPassword(SECOND.password);
    db.prepare(
      'insert into user (id, name, password_hash, created_at, updated_at) values (?, ?, ?, ?, ?)'
    ).run(SECOND.id, SECOND.name, passwordHash, now, now);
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

test('the administrator opens Administration from Settings and sees the accounts', async ({
  browser
}) => {
  const page = await signIn(browser, 'Demo', 'coffee-nerd');
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Administration', level: 2 })).toBeVisible();
  const row = page.getByRole('link', { name: /^Accounts/ });
  await expect(row).toContainText('Everyone who uses this server');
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

  // Back leads to Settings.
  await page.getByRole('link', { name: 'Back to Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();

  // Offline, Administration is not on the phone, and says it needs a connection.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.context().setOffline(true);
  await page.getByRole('link', { name: /^Accounts/ }).click();
  await expect(page.getByText('Administration needs a connection.')).toBeVisible();
  await page.context().setOffline(false);
  await page.context().close();
});

test('another account sees no Administration and gets 403 on its page', async ({ browser }) => {
  await addSecondAccount();
  const page = await signIn(browser, SECOND.name, SECOND.password);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your data', level: 2 })).toBeVisible();
  await expect(page.getByText('Administration')).toHaveCount(0);
  await expect(page.getByRole('link', { name: /^Accounts/ })).toHaveCount(0);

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
