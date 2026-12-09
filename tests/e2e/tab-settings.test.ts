import { readFileSync } from 'node:fs';
import Database from 'better-sqlite3';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { seededDatabase } from './installations';
import { fixClock } from './clock';

// Settings: the dose, yield and time steps and the exports. Each test leaves the steps as it found them. The page is saved to screenshots/.
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);
const NOTHING_CHANGED = 'You are offline. This needs a connection, so nothing was changed.';

let context: BrowserContext;
let page: Page;

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  await fixClock(context);
  page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Name').fill('Demo');
  await page.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
});

test.afterAll(() => context.close());

const settled = () =>
  page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );

function count(table: string): number {
  const db = new Database(DATABASE, { readonly: true });
  try {
    return (db.prepare(`select count(*) as n from ${table}`).get() as { n: number }).n;
  } finally {
    db.close();
  }
}

const steps = (name: string) => page.getByRole('radiogroup', { name });

test('Settings: steps, your data, Sign out and the version, on one screen', async () => {
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Steps', level: 2 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your data', level: 2 })).toBeVisible();
  // 0.1 g, 0.1 g and 1 s until changed.
  await expect(steps('Dose').getByRole('radio', { checked: true })).toHaveText('0.1 g');
  await expect(steps('Yield').getByRole('radio', { checked: true })).toHaveText('0.1 g');
  await expect(steps('Time').getByRole('radio', { checked: true })).toHaveText('1 s');
  for (const name of ['Export shots', 'Export everything', 'Sign out'])
    await expect(page.getByRole('button', { name: new RegExp(`^${name}`) })).toBeVisible();
  // The backup holds every account: it is in Administration (tab-administration.test.ts).
  await expect(page.getByRole('button', { name: /^Download backup/ })).toHaveCount(0);
  // The demo journal has entries: an import adds to it what it doesn't have yet.
  await expect(page.getByLabel('Import everything')).toBeEnabled();
  await expect(page.locator('label', { hasText: 'Import everything' })).toContainText(
    'Add what this journal doesn’t have yet from an export'
  );
  await expect(page.getByText(/^Version /)).toBeVisible();
  await settled();
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('.cn-root')!].map(
      (el) => el.scrollHeight - el.clientHeight
    )
  );
  expect(overflow).toEqual([0, 0]);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'screenshots/Settings.png' });
});

test('with less height, Settings scrolls to Sign out and the version', async () => {
  const size = page.viewportSize()!;
  // An installed app on the reference phone loses the status and gesture bars.
  await page.setViewportSize({ width: size.width, height: 760 });
  try {
    const version = page.getByText(/^Version /);
    // A swipe, not scrollIntoView: that would also move .cn-root, which a finger cannot.
    await page.mouse.move(size.width / 2, 400);
    await page.mouse.wheel(0, 1000);
    const shown = await version.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
      return box.bottom <= window.innerHeight && hit === el;
    });
    expect(shown).toBe(true);
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
  } finally {
    await page.setViewportSize(size);
  }
});

test('a step tapped in Settings is saved at once and used by the shot form', async () => {
  await steps('Dose').getByRole('radio', { name: '0.5 g', exact: true }).click();
  await expect(steps('Dose').getByRole('radio', { name: '0.5 g', exact: true })).toBeChecked();
  await steps('Time').getByRole('radio', { name: '0.1 s', exact: true }).click();
  await expect(steps('Time').getByRole('radio', { name: '0.1 s', exact: true })).toBeChecked();
  await page.goto('/shot/new');
  await expect(page.getByRole('button', { name: /^Dose plus 0\.5 gram/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Time plus 0\.1 second/ })).toBeVisible();
  await page.goto('/library/gear/espresso/setup');
  await expect(page.getByRole('button', { name: /^Dose plus 0\.5 gram/ })).toBeVisible();

  await page.goto('/settings');
  await steps('Dose').getByRole('radio', { name: '0.1 g', exact: true }).click();
  await expect(steps('Dose').getByRole('radio', { name: '0.1 g', exact: true })).toBeChecked();
  await steps('Time').getByRole('radio', { name: '1 s', exact: true }).click();
  await expect(steps('Time').getByRole('radio', { name: '1 s', exact: true })).toBeChecked();
});

test('"Export shots" saves a CSV file with one row per shot', async () => {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Export shots/ }).click()
  ]);
  expect(file.suggestedFilename()).toMatch(/^coffee-nerd-shots-\d{4}-\d{2}-\d{2}\.csv$/);
  const lines = readFileSync(await file.path(), 'utf8').split('\r\n');
  expect(lines[0]).toMatch(/^\uFEFFDate,Time of day,Bean,/);
  expect(lines).toHaveLength(count('shot') + 2);
});

test('"Export everything" saves all the account holds as JSON', async () => {
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /^Export everything/ }).click()
  ]);
  expect(file.suggestedFilename()).toMatch(/^coffee-nerd-everything-\d{4}-\d{2}-\d{2}\.json$/);
  const all = JSON.parse(readFileSync(await file.path(), 'utf8'));
  expect(all.shots).toHaveLength(count('shot'));
  expect(all.gear).toHaveLength(count('gear'));
  expect(all.account).toEqual({ name: 'Demo' });
});

test('offline, the steps and the downloads need a connection and change nothing', async () => {
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await context.setOffline(true);
  const line = page.getByRole('status').filter({ hasText: /offline/i });
  await steps('Dose').getByRole('radio', { name: '1 g', exact: true }).click();
  await expect(line).toHaveText(NOTHING_CHANGED);
  await expect(steps('Dose').getByRole('radio', { name: '0.1 g', exact: true })).toBeChecked();
  let downloaded = false;
  page.on('download', () => (downloaded = true));
  await page.getByRole('button', { name: /^Export everything/ }).click();
  await expect(line).toHaveText(NOTHING_CHANGED);
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  expect(downloaded).toBe(false);
  await context.setOffline(false);
});
