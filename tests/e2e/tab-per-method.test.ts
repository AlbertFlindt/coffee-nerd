import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fixClock } from './clock';

// Home, the Journal and Insights per brew method (docs/SPEC.md §4.9): an espresso, then a pour over
// are logged with the demo bean; Home follows it, the Journal and the shot detail show its water, and Insights show one
// method at a time. Its own installation.
test.describe.configure({ mode: 'serial' });

let context: BrowserContext;
let page: Page;

const settled = () =>
  page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );

async function screenshot(name: string) {
  await page.evaluate(() => document.fonts.ready);
  await settled();
  await page.screenshot({ path: `screenshots/${name}.png` });
}

async function expectNoPageScroll() {
  await settled();
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('.cn-root')!].map(
      (el) => el.scrollHeight - el.clientHeight
    )
  );
  expect(overflow).toEqual([0, 0]);
}

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  await fixClock(context);
  page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Name').fill('Demo');
  await page.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test.afterAll(async () => {
  await context.close();
});

test('an espresso and then a pour over are logged with the bean on Home', async () => {
  await page.goto('/shot/new');
  await expect(page.getByRole('heading', { name: 'New shot' })).toBeVisible();
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();

  await page.goto('/library/gear/pour-over');
  await page.getByRole('button', { name: 'Add gear' }).click();
  await page.getByRole('button', { name: 'Dripper' }).click();
  await page.getByLabel('Name').fill('Hario V60');
  await page.getByRole('radio', { name: 'Cone' }).click();
  await page.getByRole('button', { name: 'Add dripper' }).click();
  await expect(page.getByRole('link', { name: /Hario V60/ })).toBeVisible();

  await page.goto('/shot/new?method=pour_over');
  await expect(page.getByRole('heading', { name: 'New pour over' })).toBeVisible();
  await page.getByRole('button', { name: /^Time, .*tap to type$/ }).click();
  await page.getByRole('textbox', { name: 'Time' }).fill('185');
  await page.getByRole('textbox', { name: 'Time' }).press('Enter');
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test('HomePourOver: Home follows the method brewed last and shows its water', async () => {
  const last = page.getByRole('link', { name: /Last shot/ });
  await expect(last).toContainText('Water');
  await expect(last).toContainText(/250\s*g/);
  await expect(last).toContainText('1 : 16.7');
  await expect(last).not.toContainText('Out');
  await expectNoPageScroll();
  await screenshot('HomePourOver');
});

test('JournalPourOver: the row names the method and its water', async () => {
  await page.goto('/journal');
  const row = page.locator('a[href^="/journal/0"]').first();
  // The group names the method; the row has the water where espresso's out is.
  await expect(page.locator('.cn-group__sub', { hasText: 'Pour over' }).first()).toBeVisible();
  await expect(row).toContainText(/15\.0\s*in g\s*250\s*water g\s*185\s*s\s*time/);
  await screenshot('JournalPourOver');
  await row.click();
  const tiles = page.getByRole('region', { name: 'Core values' });
  await expect(tiles).toContainText('Water');
  await expect(tiles).toContainText('250');
  await expect(tiles).not.toContainText('Yield');
  await expect(tiles).toContainText(/185\s*s/);
  await expect(tiles).toContainText('ratio 1 : 16.7');
  // Its recipe is new among pour overs; the espresso before it is not compared.
  await expect(tiles.locator('.cn-tag')).toHaveText('New recipe');
  await expectNoPageScroll();
  await screenshot('ShotPourOver');
});

test('InsightsPerMethod: one method at a time, with a choice', async () => {
  await page.goto('/insights');
  const methods = page.getByRole('radiogroup', { name: 'Brew method' });
  await expect(methods.getByRole('radio', { name: 'Pour over' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(page.getByText('From 1 shot · 1 bean')).toBeVisible();
  await expectNoPageScroll();
  await screenshot('InsightsPerMethod');
  await methods.getByRole('radio', { name: 'Espresso' }).click();
  await expect(methods.getByRole('radio', { name: 'Espresso' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(page).toHaveURL(/\/insights\?method=espresso$/);
});
