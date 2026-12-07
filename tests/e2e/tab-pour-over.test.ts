import { expect, test, type BrowserContext, type Locator, type Page } from '@playwright/test';
import { fixClock } from './clock';

// Pour over (docs/SPEC.md §4.9): a dripper and a filter in Gear, the pour over form with its water,
// total time and Setup sheet (temperature, bloom, pours, filter). Its own installation.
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

async function addGear(kind: string, name: string, choice: string) {
  await page.goto('/library/gear');
  await page.getByRole('button', { name: 'Add gear' }).click();
  await page.getByRole('button', { name: kind }).click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('radio', { name: choice }).click();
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

test('AddDripper: a dripper and a filter are added in Gear', async () => {
  await addGear('Pour over dripper', 'Hario V60', 'Cone');
  await screenshot('AddDripper');
  await page.getByRole('button', { name: 'Add dripper' }).click();
  await addGear('Pour over filter', 'Hario paper', 'Paper');
  await page.getByRole('button', { name: 'Add filter' }).click();
  await expect(page.getByRole('link', { name: /Hario V60\s*Pour over · Cone/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /Hario paper\s*Pour over · Paper/ })).toBeVisible();
});

test('PourOver: water and total time on the form, the ratio from the water', async () => {
  await page.goto('/shot/new');
  await page.getByRole('radio', { name: 'Pour over' }).click();
  await expect(page.getByRole('heading', { name: 'New pour over' })).toBeVisible();
  await expect(card('Water')).toContainText('250');
  await expect(card('Time')).toBeVisible();
  await expect(card('Yield')).toHaveCount(0);
  await expect(page.getByText('Ratio 1 : 16.7')).toBeVisible();
  await page.getByRole('button', { name: /^Time, .*tap to type$/ }).click();
  await page.getByRole('textbox', { name: 'Time' }).fill('185');
  await page.getByRole('textbox', { name: 'Time' }).press('Enter');
  await expectNoPageScroll();
  await screenshot('PourOver');
});

test('PourOverSetup: temperature, bloom, pours and the filter', async () => {
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Setup', exact: true });
  await expect(sheet.getByText('Water temperature')).toBeVisible();
  await expect(sheet.getByRole('switch', { name: 'Bloom', exact: true })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(sheet.getByRole('button', { name: 'Pours, tap for the next option' })).toHaveText(
    '3 pours'
  );
  await expect(sheet.getByRole('button', { name: /^Filter/ })).toContainText('Hario paper');
  await expect(sheet.getByText(/Puck prep/)).toHaveCount(0);
  await screenshot('PourOverSetup');
  await sheet.getByRole('button', { name: 'Pours, tap for the next option' }).click();
  await expect(sheet.getByRole('button', { name: 'Pours, tap for the next option' })).toHaveText(
    '4 pours'
  );
  await sheet.getByRole('button', { name: /^Filter/ }).click();
  await sheet.getByRole('button', { name: 'No filter' }).click();
  await page.getByRole('button', { name: 'Close Setup' }).click({ position: { x: 200, y: 40 } });
});

test('a saved pour over keeps its time, filter and bloom', async () => {
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  await page.goto('/journal');
  await page.locator('a[href^="/journal/0"]').first().click();
  await expect(page.getByText(/Bloom 45 g · Bloom time 40 s · 4 pours/)).toBeVisible();
  await page.goto('/shot/new');
  await expect(page.getByRole('heading', { name: 'New pour over' })).toBeVisible();
  await expect(page.getByText('Recipe reused 1x')).toBeVisible();
});
