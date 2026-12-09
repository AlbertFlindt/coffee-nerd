import Database from 'better-sqlite3';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { seededDatabase } from './installations';
import { fixClock } from './clock';

// Administration › Sign-in and removing an account (docs/SPEC.md §3, `server_settings`): this
// installation has the test OpenID Connect provider ("Test ID", tests/e2e/oidc-provider.mjs) and trusts
// a Remote-User header from this machine. The administrator ("Demo") links Test ID, turns password
// sign-in off, lets single sign-on make accounts, then removes the account it made. The screens are
// saved to screenshots/.
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);

let context: BrowserContext;
let admin: Page;

const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null)))
  );
const fits = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight);

async function fresh(browser: Browser, headers?: Record<string, string>): Promise<Page> {
  const other = await browser.newContext(headers ? { extraHTTPHeaders: headers } : {});
  await fixClock(other);
  return other.newPage();
}

async function signInWithTestId(page: Page, as: 'Albert' | 'Nora') {
  await page.goto('/login');
  await page.getByRole('link', { name: 'Sign in with Test ID' }).click();
  await page.getByRole('link', { name: `Continue as ${as}` }).click();
}

function accountsNamed(name: string): number {
  const db = new Database(DATABASE, { readonly: true });
  try {
    return db.prepare('select count(*) from user where name = ?').pluck().get(name) as number;
  } finally {
    db.close();
  }
}

const passwordSwitch = (page: Page) =>
  page.getByRole('switch', { name: 'Sign in with a password' });
const makesSwitch = (page: Page) =>
  page.getByRole('switch', { name: 'Single sign-on makes accounts' });

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  await fixClock(context);
  admin = await context.newPage();
  await admin.goto('/login');
  await admin.getByLabel('Name').fill('Demo');
  await admin.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await admin.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(admin).not.toHaveURL(/\/login$/);
});

test.afterAll(() => context.close());

test('password sign-in cannot go off before the administrator links single sign-on', async () => {
  await admin.goto('/settings/administration');
  await expect(admin.getByRole('heading', { name: 'Sign-in', level: 2 })).toBeVisible();
  await expect(passwordSwitch(admin)).toHaveAttribute('aria-checked', 'true');
  await expect(passwordSwitch(admin)).toBeDisabled();
  await expect(admin.getByText('Link single sign-on to your account in Settings')).toBeVisible();
  await expect(makesSwitch(admin)).toHaveAttribute('aria-checked', 'false');
  expect(await fits(admin)).toBe(true);
  await admin.screenshot({ path: 'screenshots/Administration-sign-in.png' });
});

test('once linked, the administrator turns password sign-in off; the sign-in page offers Test ID only', async ({
  browser
}) => {
  await admin.goto('/settings');
  await admin.getByRole('button', { name: /^Link Test ID/ }).click();
  await admin.getByRole('link', { name: 'Continue as Albert' }).click();
  await expect(admin).toHaveURL(/\/settings$/);

  await admin.goto('/settings/administration');
  await expect(passwordSwitch(admin)).toBeEnabled();
  await passwordSwitch(admin).click();
  await expect(passwordSwitch(admin)).toHaveAttribute('aria-checked', 'false');
  await expect(admin.getByText('Off: only single sign-on signs in')).toBeVisible();
  // No one-time passwords while they could not be used.
  await expect(admin.getByRole('button', { name: 'Add an account' })).toHaveCount(0);
  await expect(admin.getByText(/Password sign-in is off, so a one-time password/)).toBeVisible();
  await admin.screenshot({ path: 'screenshots/Administration-password-sign-in-off.png' });

  // Settings no longer offers Change password, and its page goes back to Settings.
  await admin.goto('/settings');
  await expect(admin.getByRole('link', { name: /^Change password/ })).toHaveCount(0);
  await admin.goto('/settings/password');
  await expect(admin).toHaveURL(/\/settings$/);

  const visitor = await fresh(browser);
  await visitor.goto('/login');
  await expect(visitor.getByLabel('Password', { exact: true })).toHaveCount(0);
  await expect(visitor.getByRole('link', { name: 'Sign in with Test ID' })).toHaveClass(
    /cn-btn-primary/
  );
  await expect(visitor.getByText('Password sign-in is off on this server.')).toBeVisible();
  expect(await fits(visitor)).toBe(true);
  await visitor.screenshot({ path: 'screenshots/sign-in-password-off.png' });

  // A password sent anyway is refused by the server.
  const origin = new URL(visitor.url()).origin;
  const sent = await visitor.request.post('/login', {
    form: { name: 'Demo', password: 'coffee-nerd' },
    headers: { origin, accept: 'text/html' },
    maxRedirects: 0
  });
  expect(sent.status()).toBe(403);
  await visitor.goto('/');
  await expect(visitor).toHaveURL(/\/login$/);

  // The administrator signs in with Test ID.
  await signInWithTestId(visitor, 'Albert');
  await expect(visitor).toHaveURL(/\/$/);
  await visitor.context().close();
});

test('an identity nobody linked gets in only once single sign-on makes accounts', async ({
  browser
}) => {
  const nora = await fresh(browser);
  await signInWithTestId(nora, 'Nora');
  await expect(nora.getByRole('alert')).toHaveText(
    'This Test ID account has no journal here. Ask the administrator.'
  );
  expect(accountsNamed('Nora')).toBe(0);

  await admin.goto('/settings/administration');
  await makesSwitch(admin).click();
  await expect(makesSwitch(admin)).toHaveAttribute('aria-checked', 'true');

  await signInWithTestId(nora, 'Nora');
  // A new, empty journal: the step-by-step start.
  await expect(nora.getByText('Step 1 of 5')).toBeVisible();
  expect(accountsNamed('Nora')).toBe(1);
  // Signing in again finds the same account.
  await nora.context().clearCookies();
  await signInWithTestId(nora, 'Nora');
  await expect(nora).toHaveURL(/\/$/);
  expect(accountsNamed('Nora')).toBe(1);
  await nora.context().close();

  // Behind the sign-in proxy too.
  const pia = await fresh(browser, { 'Remote-User': 'Pia' });
  await pia.goto('/');
  await expect(pia.getByText('Step 1 of 5')).toBeVisible();
  expect(accountsNamed('Pia')).toBe(1);
  await pia.context().close();
});

test('the administrator removes an account and its journal after a confirmation that names it', async ({
  browser
}) => {
  await admin.goto('/settings/administration');
  await admin.getByRole('button', { name: /^Nora/ }).click();
  const dialog = admin.getByRole('dialog', { name: 'Remove account and journal' });
  await expect(dialog.getByRole('heading')).toHaveText('Remove Nora and their journal?');
  await expect(dialog).toContainText('0 shots');
  await expect(dialog).toContainText('This cannot be undone.');
  await expect(dialog.getByRole('button', { name: 'Remove account and journal' })).toHaveClass(
    /cn-btn-danger/
  );
  await settled(admin);
  await admin.screenshot({ path: 'screenshots/Administration-remove-account.png' });
  await dialog.getByRole('button', { name: 'Keep it' }).click();
  await expect(dialog).toHaveCount(0);
  expect(accountsNamed('Nora')).toBe(1);

  await admin.getByRole('button', { name: /^Nora/ }).click();
  await dialog.getByRole('button', { name: 'Remove account and journal' }).click();
  await expect(admin.getByRole('status')).toHaveText('Nora and their journal are removed.');
  await expect(admin.getByRole('button', { name: /^Nora/ })).toHaveCount(0);
  expect(accountsNamed('Nora')).toBe(0);

  // Your own row offers no removal.
  await admin.getByRole('button', { name: /^Demo/ }).click();
  const own = admin.getByRole('dialog', { name: 'Your own password' });
  await expect(own.getByRole('button', { name: /Remove/ })).toHaveCount(0);
  await own.getByRole('button', { name: 'Close' }).click();

  // With passwords back on, the account sheet offers both choices.
  await passwordSwitch(admin).click();
  await expect(passwordSwitch(admin)).toHaveAttribute('aria-checked', 'true');
  await admin.getByRole('button', { name: /^Pia/ }).click();
  const choices = admin.getByRole('dialog', { name: 'Pia' });
  await expect(choices.getByRole('button', { name: 'Give a one-time password' })).toBeVisible();
  await expect(choices.getByRole('button', { name: 'Remove account and journal' })).toBeVisible();
  await settled(admin);
  await admin.screenshot({ path: 'screenshots/Administration-account-choices.png' });
  await choices.getByRole('button', { name: 'Close' }).click();

  const visitor = await fresh(browser);
  await visitor.goto('/login');
  await expect(visitor.getByLabel('Password', { exact: true })).toBeVisible();
  await visitor.context().close();
});
