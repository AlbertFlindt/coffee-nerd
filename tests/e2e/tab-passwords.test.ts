import { expect, test, type Browser, type Page } from '@playwright/test';
import { fixClock } from './clock';

// Passwords in the app: "Demo" changes their own in Settings (the current one first; other devices are
// signed out, this one stays), then, as the administrator, gives Bea a one-time password in
// Administration: Bea's device is signed out and Bea must choose a new password. Change password, the
// confirmation and the new one-time password are saved to screenshots/.
test.describe.configure({ mode: 'serial' });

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

test('you change your own password in Settings and sign in with it', async ({ browser }) => {
  const page = await openSignIn(browser);
  await signIn(page, 'Demo', 'coffee-nerd');
  await expect(page).not.toHaveURL(/\/login$/);
  // A second device of the same account.
  const other = await openSignIn(browser);
  await signIn(other, 'Demo', 'coffee-nerd');
  await expect(other).not.toHaveURL(/\/login$/);

  await page.goto('/settings');
  await page.getByRole('link', { name: /Change password/ }).click();
  await expect(page).toHaveURL(/\/settings\/password$/);
  await expect(page.getByRole('heading', { name: 'Change password' })).toBeVisible();
  expect(await fitsScreen(page)).toEqual([0, 0]);

  // Show and hide, as on the other password fields.
  const current = page.getByLabel('Current password');
  await current.fill('coffee-nerd');
  await page.getByRole('button', { name: 'Show password' }).first().click();
  await expect(current).toHaveAttribute('type', 'text');
  await settled(page);
  await page.screenshot({ path: 'screenshots/Change-password.png' });
  await page.getByRole('button', { name: 'Show password' }).first().click();
  await expect(current).toHaveAttribute('type', 'password');

  // A wrong current password is refused and changes nothing.
  await current.fill('not-my-password');
  await page.getByLabel('New password', { exact: true }).fill('ristretto-rules');
  await page.getByLabel('New password again').fill('ristretto-rules');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('alert')).toHaveText('That is not your current password.');

  await page.getByLabel('Current password').fill('coffee-nerd');
  await page.getByLabel('New password', { exact: true }).fill('ristretto-rules');
  await page.getByLabel('New password again').fill('ristretto-rules');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByRole('status')).toHaveText(
    'Password changed. Your other devices are signed out.'
  );

  // This device stays signed in; the other one is signed out.
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/settings$/);
  await other.goto('/settings');
  await expect(other).toHaveURL(/\/login$/);
  await signIn(other, 'Demo', 'coffee-nerd');
  await expect(other.getByRole('alert')).toHaveText('That name and password do not match.');
  await signIn(other, 'Demo', 'ristretto-rules');
  await expect(other).not.toHaveURL(/\/login$/);
  await other.context().close();
  await page.context().close();
});

test('the administrator gives Bea a one-time password: her device is signed out and she chooses a new one', async ({
  browser
}) => {
  const admin = await openSignIn(browser);
  await signIn(admin, 'Demo', 'ristretto-rules');
  await expect(admin).not.toHaveURL(/\/login$/);
  await admin.goto('/settings/administration');
  await admin.getByLabel('Name').fill('Bea');
  await admin.getByRole('button', { name: 'Add an account' }).click();
  const first = (await admin.getByRole('status').locator('.password').innerText()).trim();
  await admin.getByRole('link', { name: 'Done' }).click();

  // Bea signs in, chooses her password and stays signed in on her phone.
  const bea = await openSignIn(browser);
  await signIn(bea, 'Bea', first);
  await expect(bea).toHaveURL(/\/choose-password$/);
  await bea.getByLabel('New password', { exact: true }).fill('lungo-at-night');
  await bea.getByLabel('New password again').fill('lungo-at-night');
  await bea.getByRole('button', { name: 'Save password' }).click();
  await expect(bea).not.toHaveURL(/\/choose-password$/);

  // Not for your own account: Settings or the reset script.
  await admin.getByRole('button', { name: /^Demo/ }).click();
  const own = admin.getByRole('dialog', { name: 'Your own password' });
  await expect(own).toContainText('Change your password in Settings');
  await expect(own.getByRole('link', { name: 'Change password' })).toBeVisible();
  await own.getByRole('button', { name: 'Close' }).click();
  await expect(own).toHaveCount(0);

  // Bea forgot it: her row offers it, a confirmation follows, and "Keep it" changes nothing.
  const giveOneTimePassword = async () => {
    await admin.getByRole('button', { name: /^Bea/ }).click();
    await admin
      .getByRole('dialog', { name: 'Bea' })
      .getByRole('button', { name: 'Give a one-time password' })
      .click();
  };
  await giveOneTimePassword();
  const dialog = admin.getByRole('dialog', { name: 'Give a one-time password' });
  await expect(dialog.getByRole('heading')).toHaveText('Give Bea a one-time password?');
  await expect(dialog.getByRole('button', { name: 'Give a one-time password' })).toHaveClass(
    /cn-btn-danger/
  );
  await settled(admin);
  await admin.screenshot({ path: 'screenshots/Administration-give-one-time-password.png' });
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(dialog).toHaveCount(0);
  await bea.reload();
  await expect(bea).not.toHaveURL(/\/login$/);

  await giveOneTimePassword();
  await dialog.getByRole('button', { name: 'Give a one-time password' }).click();
  const given = admin.getByRole('status');
  await expect(given).toContainText('One-time password for Bea');
  await expect(given).toContainText("Bea's devices are signed out");
  const second = (await given.locator('.password').innerText()).trim();
  expect(second).toMatch(/^[a-z2-9]{4}(-[a-z2-9]{4}){3}$/);
  expect(second).not.toBe(first);
  await expect(admin.getByRole('button', { name: /^Bea/ })).toContainText(
    'Has not chosen a password yet'
  );
  expect(await fitsScreen(admin)).toEqual([0, 0]);
  await settled(admin);
  await admin.screenshot({ path: 'screenshots/Administration-one-time-password-given.png' });

  // Bea's phone is signed out; her own password no longer works; the new one leads to choosing one.
  await bea.goto('/journal');
  await expect(bea).toHaveURL(/\/login$/);
  await signIn(bea, 'Bea', 'lungo-at-night');
  await expect(bea.getByRole('alert')).toHaveText('That name and password do not match.');
  await signIn(bea, 'Bea', second);
  await expect(bea).toHaveURL(/\/choose-password$/);
  await bea.getByLabel('New password', { exact: true }).fill('doppio-at-dusk');
  await bea.getByLabel('New password again').fill('doppio-at-dusk');
  await bea.getByRole('button', { name: 'Save password' }).click();
  await expect(bea).not.toHaveURL(/\/choose-password$/);

  // The administrator stayed signed in throughout.
  await admin.goto('/settings/administration');
  await expect(admin).toHaveURL(/\/settings\/administration$/);
  await bea.context().close();
  await admin.context().close();
});
