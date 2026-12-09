import Database from 'better-sqlite3';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { seededDatabase } from './installations';
import { fixClock } from './clock';

// More accounts: the administrator ("Demo") adds Bea in Administration and gets her one-time password
// once. Bea signs in with it, must choose a new password before anything else opens, gets the
// step-by-step start and sees nothing of Demo's journal. The add result and "Choose a new password" are
// saved to screenshots/.
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);
let oneTimePassword = '';

async function openSignIn(browser: Browser): Promise<Page> {
  const context = await browser.newContext();
  await fixClock(context);
  const page = await context.newPage();
  await page.goto('/login');
  return page;
}

async function signIn(page: Page, name: string, password: string) {
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all([
      document.fonts.ready,
      ...document.getAnimations().map((a) => a.finished.catch(() => null))
    ])
  );

const fitsScreen = (page: Page) =>
  page.evaluate(() =>
    [document.documentElement, document.querySelector('.cn-root')!].map(
      (el) => el.scrollHeight - el.clientHeight
    )
  );

test('the administrator adds an account and sees its one-time password once', async ({
  browser
}) => {
  const page = await openSignIn(browser);
  await signIn(page, 'Demo', 'coffee-nerd');
  await expect(page).not.toHaveURL(/\/login$/);
  await page.goto('/settings/administration');

  // A name already used, ignoring case, is refused.
  await page.getByLabel('Name').fill('demo');
  await page.getByRole('button', { name: 'Add an account' }).click();
  await expect(page.getByRole('alert')).toHaveText('There is already an account named Demo.');

  await page.getByLabel('Name').fill('Bea');
  await page.getByRole('button', { name: 'Add an account' }).click();
  const added = page.getByRole('status');
  await expect(added).toContainText('One-time password for Bea');
  await expect(added).toContainText('It is shown only this once.');
  oneTimePassword = (await added.locator('.password').innerText()).trim();
  expect(oneTimePassword).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
  // The list has Bea at once.
  await expect(page.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByRole('listitem').nth(1)).toHaveText(/Bea\s*Account/);
  expect(await fitsScreen(page)).toEqual([0, 0]);
  await settled(page);
  await page.screenshot({ path: 'screenshots/Administration-account-added.png' });

  // Stored only as a hash: not in the database as it is.
  const db = new Database(DATABASE, { readonly: true });
  try {
    const row = db
      .prepare('select password_hash, must_change_password, is_admin from user where name = ?')
      .get('Bea') as { password_hash: string; must_change_password: number; is_admin: number };
    expect(row).toMatchObject({ must_change_password: 1, is_admin: 0 });
    expect(row.password_hash).not.toContain(oneTimePassword);
  } finally {
    db.close();
  }

  // Done: the add form is back and the password is gone, also after a reload.
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: 'Add an account' })).toBeVisible();
  await expect(page.getByText(oneTimePassword)).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(oneTimePassword)).toHaveCount(0);

  await page.goto('/settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.context().close();
});

test('the new account signs in with the one-time password and must choose its own first', async ({
  browser
}) => {
  const page = await openSignIn(browser);
  await signIn(page, 'bea', oneTimePassword);
  await expect(page).toHaveURL(/\/choose-password$/);
  await expect(page.getByRole('heading', { name: 'Choose a new password' })).toBeVisible();
  await expect(page.getByText('Welcome, Bea.')).toBeVisible();
  expect(await fitsScreen(page)).toEqual([0, 0]);
  await settled(page);
  await page.screenshot({ path: 'screenshots/Choose-password.png' });

  // Every page leads back here until a password is chosen.
  for (const path of ['/', '/journal', '/library/beans', '/settings', '/shot/new']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/choose-password$/);
  }

  // Signing out still works, and the next sign-in comes back here.
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL(/\/login$/);
  await signIn(page, 'Bea', oneTimePassword);
  await expect(page).toHaveURL(/\/choose-password$/);

  // Show and hide, as on "Create your account".
  const field = page.getByLabel('New password', { exact: true });
  await field.fill('lungo-at-night');
  await page.getByRole('button', { name: 'Show password' }).first().click();
  await expect(field).toHaveAttribute('type', 'text');
  await page.getByRole('button', { name: 'Show password' }).first().click();
  await expect(field).toHaveAttribute('type', 'password');

  await page.getByLabel('New password again').fill('lungo-at-noon');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('alert')).toHaveText('The two passwords are not the same.');

  await page.getByLabel('New password', { exact: true }).fill(oneTimePassword);
  await page.getByLabel('New password again').fill(oneTimePassword);
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'Choose a password other than the one-time password.'
  );

  await page.getByLabel('New password', { exact: true }).fill('lungo-at-night');
  await page.getByLabel('New password again').fill('lungo-at-night');
  await page.getByRole('button', { name: 'Save password' }).click();
  // An empty journal: the step-by-step start.
  await expect(page).toHaveURL(/\/library\/gear\/new\?kind=machine&guide=1$/);
  await expect(page.getByText('Step 1 of 5')).toBeVisible();
  await page.goto('/choose-password');
  await expect(page).not.toHaveURL(/\/choose-password$/);
  await page.context().close();
});

test('the new account sees none of the other journal, and the one-time password no longer works', async ({
  browser
}) => {
  const page = await openSignIn(browser);
  await signIn(page, 'Bea', oneTimePassword);
  await expect(page.getByRole('alert')).toHaveText('That name and password do not match.');
  await signIn(page, 'Bea', 'lungo-at-night');
  await expect(page).not.toHaveURL(/\/login$/);

  const db = new Database(DATABASE, { readonly: true });
  const demo = db.prepare("select id from user where name = 'Demo'").get() as { id: string };
  const demoBean = db.prepare('select id, name from bean where owner_id = ?').get(demo.id) as {
    id: string;
    name: string;
  };
  const demoGear = db.prepare('select id from gear where owner_id = ?').get(demo.id) as {
    id: string;
  };
  db.close();

  await page.goto('/journal');
  await expect(page.getByText(demoBean.name)).toHaveCount(0);
  await page.goto('/library/beans');
  await expect(page.getByText(demoBean.name)).toHaveCount(0);
  await page.goto('/library/gear/espresso');
  await expect(page.getByText('Lelit Bianca')).toHaveCount(0);
  // The other journal's ids open nothing.
  expect((await page.goto(`/library/beans/${demoBean.id}`))?.status()).toBe(404);
  expect((await page.goto(`/library/gear/${demoGear.id}`))?.status()).toBe(404);
  // No Administration for Bea.
  await page.goto('/settings');
  await expect(page.getByText('Administration')).toHaveCount(0);
  expect((await page.goto('/settings/administration'))?.status()).toBe(403);
  await page.context().close();
});
