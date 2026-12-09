import Database from 'better-sqlite3';
import { expect, test, type Page } from '@playwright/test';
import { seededDatabase } from './installations';
import { openPage } from './clock';

// An installed app on the reference phone gets about 412 × 844, not the browser's 915: every screen
// that should fit, fits there too, with only its list scrolling. Settings and Insights scroll by design.
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser);
  await page.setViewportSize({ width: 412, height: 844 });
  await page.goto('/login');
  await page.getByLabel('Name').fill('Demo');
  await page.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test.afterAll(() => page.close());

function first(query: string): string {
  const db = new Database(DATABASE);
  try {
    return (db.prepare(query).get() as { id: string }).id;
  } finally {
    db.close();
  }
}

async function expectNoPageScroll() {
  await page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('.cn-root')!].map(
      (el) => el.scrollHeight - el.clientHeight
    )
  );
  expect(overflow).toEqual([0, 0]);
}

const SCREENS: [string, () => string][] = [
  ['Home', () => '/'],
  ['Journal', () => '/journal'],
  ['New shot', () => '/shot/new'],
  ['Library', () => '/library'],
  ['Beans', () => '/library/beans'],
  ['A bean', () => `/library/beans/${first("select id from bean where status = 'open'")}`],
  ['Gear', () => '/library/gear'],
  ['Espresso gear', () => '/library/gear/espresso'],
  ['My setup', () => '/library/gear/espresso/setup'],
  ['Brew prep', () => '/library/brew-prep'],
  ['Tags', () => '/library/tags'],
  ['API token', () => '/settings/api'],
  ['Change password', () => '/settings/password']
];

for (const [name, path] of SCREENS)
  test(`${name} fits 412 × 844 without the page scrolling`, async () => {
    await page.goto(path());
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expectNoPageScroll();
  });
