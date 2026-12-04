import { expect, test, type Page } from '@playwright/test';
import { openPage } from './clock';

// "+" pressed on a Library page: Save and Back return to that page, which shows the "Shot saved" bar.
// Its own installation: the shot saved here stays in it.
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

test('Back from a shot opened on a Library page returns to that page', async () => {
  await page.goto('/library/beans');
  const heading = await page.getByRole('heading', { level: 1 }).innerText();
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(page).toHaveURL(/\/shot\/new\?from=%2Flibrary%2Fbeans$/);
  await page.getByRole('link', { name: 'Back without saving' }).click();
  await expect(page).toHaveURL(/\/library\/beans$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(heading);
});

test('Save returns to the Library page and says the shot was saved', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page).toHaveURL(/\/library\/beans$/);
  await expect(page.getByRole('status').filter({ hasText: 'Shot saved' })).toBeVisible();
});

test('a "from" that is not a Library page returns Home', async () => {
  await page.goto('/shot/new?from=%2F%2Fexample.com%2Flibrary');
  await page.getByRole('link', { name: 'Back without saving' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});
