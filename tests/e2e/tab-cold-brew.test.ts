import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { fixClock } from './clock';

// Cold brew (docs/SPEC.md §4.9): a brewer in Gear, the method choice on the shot form, its own cards
// and Setup sheet, and the next brew starting from the last one. Its own installation.
test.describe.configure({ mode: 'serial' });

let context: BrowserContext;
let page: Page;

const settled = () =>
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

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

const card = (label: string): Locator =>
  page.getByRole('region', { name: 'Core values' }).locator('.cn-value-card', { hasText: label });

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

test('without a brewer the shot form offers no method choice', async () => {
  await page.goto('/shot/new');
  await expect(page.getByRole('heading', { name: 'New shot' })).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Brew method' })).toHaveCount(0);
});

test('AddBrewer: a cold brew brewer is added in Gear', async () => {
  await page.goto('/library/gear');
  await page.getByRole('button', { name: 'Add gear' }).click();
  await page.getByRole('button', { name: 'Cold brew brewer' }).click();
  await expect(page.getByRole('heading', { name: 'Add brewer' })).toBeVisible();
  await page.getByLabel('Name').fill('Hario jar');
  await page.getByRole('radio', { name: 'Toddy' }).click();
  await screenshot('AddBrewer');
  await page.getByRole('button', { name: 'Add brewer' }).click();
  await expect(page.getByRole('heading', { name: 'Cold brew brewers' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Hario jar\s*Cold brew · Toddy/ })).toBeVisible();
});

test('ColdBrew: the cold brew form has water, steep time and its ratio', async () => {
  await page.goto('/shot/new');
  const methods = page.getByRole('radiogroup', { name: 'Brew method' });
  await expect(methods.getByRole('radio', { name: 'Espresso' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await methods.getByRole('radio', { name: 'Cold brew' }).click();
  await expect(page.getByRole('heading', { name: 'New cold brew' })).toBeVisible();
  await expect(card('Water')).toContainText('800');
  await expect(card('Steep')).toContainText('18');
  await expect(card('Yield')).toHaveCount(0);
  await expect(page.getByText('Ratio 1 : 8.0')).toBeVisible();
  await card('Water').getByRole('button', { name: 'Water plus 10 gram' }).click();
  await expect(page.getByText('Ratio 1 : 8.1')).toBeVisible();
  await expectNoPageScroll();
  await screenshot('ColdBrew');
});

test('ColdBrewSetup: where it steeps and diluted, without basket or puck prep', async () => {
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Setup', exact: true });
  const steeps = sheet.getByRole('button', { name: 'Steeps, tap for the next option' });
  await expect(steeps).toHaveText('In the fridge');
  await expect(sheet.getByRole('switch', { name: 'Steeps' })).toHaveCount(0);
  await expect(sheet.getByRole('switch', { name: 'Diluted' })).toHaveAttribute(
    'aria-checked',
    'false'
  );
  await expect(sheet.getByText('Basket')).toHaveCount(0);
  await expect(sheet.getByText(/Puck prep/)).toHaveCount(0);
  await steeps.click();
  await expect(steeps).toHaveText('At room temperature');
  await screenshot('ColdBrewSetup');
  await steeps.click();
  await page.getByRole('button', { name: 'Close Setup' }).click({ position: { x: 200, y: 40 } });
});

test('a saved cold brew is in the Journal, and the next one starts from it', async () => {
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  await page.goto('/journal');
  await page.locator('a[href^="/journal/0"]').first().click();
  await expect(page.getByText('Water 810 g · Steep 18 h · In the fridge')).toBeVisible();
  // "+" opens the method brewed last, and the same values are the same recipe.
  await page.goto('/shot/new');
  await expect(page.getByRole('heading', { name: 'New cold brew' })).toBeVisible();
  await expect(card('Water')).toContainText('810');
  await expect(page.getByText('Recipe reused 1x')).toBeVisible();
  // Espresso is still where it was.
  await page.getByRole('radio', { name: 'Espresso' }).click();
  await expect(page.getByRole('heading', { name: 'New shot' })).toBeVisible();
  await expect(card('Yield')).toBeVisible();
});
