import { expect, test, type Page } from '@playwright/test';
import { openPage } from './clock';

// Safari's engine (WebKit, as on iPhone and iPad) on the daily path: sign in, log a shot with a score,
// find it in the Journal, edit it and delete it again. Its own installation, so nothing it does reaches
// another file. Runs in the "safari" project only.
test.describe.configure({ mode: 'serial' });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await openPage(browser);
  await page.goto('/login');
  await page.getByLabel('Name').fill('Demo');
  await page.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test.afterAll(() => page.close());

const settled = () =>
  page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );

async function expectNoPageScroll() {
  await settled();
  const overflow = await page.evaluate(() =>
    [document.documentElement, document.querySelector('.cn-root')!].map(
      (el) => el.scrollHeight - el.clientHeight
    )
  );
  expect(overflow).toEqual([0, 0]);
}

test('a shot is logged with a score, and the form fits the screen', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(page.getByRole('heading', { name: 'New shot' })).toBeVisible();
  await expectNoPageScroll();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  await page.getByRole('button', { name: /^Time, .*tap to type$/ }).click();
  await page.getByRole('textbox', { name: 'Time' }).fill('28');
  await page.getByRole('textbox', { name: 'Time' }).press('Enter');
  await page.getByRole('radio', { name: '8', exact: true }).click();
  await expect(page.getByRole('radio', { name: '8', exact: true })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('status')).toContainText('Shot saved');
});

test('the shot is in the Journal and opens', async () => {
  await page.getByRole('link', { name: 'Journal' }).click();
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible();
  await expectNoPageScroll();
  await page.getByRole('main').getByRole('link').first().click();
  await expect(page.getByRole('heading', { name: 'Shot', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Core values' })).toContainText('1.7');
});

test('the shot is edited and deleted again', async () => {
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Time plus 1 second' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Shot', level: 1 })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Core values' })).toContainText('29');
  await page.getByRole('link', { name: 'Edit' }).click();
  await page.getByRole('button', { name: 'Delete shot' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this shot' })
    .getByRole('button', { name: 'Delete shot' })
    .click();
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible();
});
