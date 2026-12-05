import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { fixClock } from './clock';

// Single sign-on beside the password (docs/SPEC.md §3, `user`): this installation has the test
// OpenID Connect provider ("Test ID", tests/e2e/oidc-provider.mjs) and trusts a Remote-User header from
// this machine, as a sign-in proxy would send it. Either signs in only once linked in Settings.
// The sign-in page and Settings are saved to screenshots/.
test.describe.configure({ mode: 'serial' });

const NOT_LINKED =
  'This Test ID account is not linked to the journal. Sign in with your password, then link it in Settings.';

let context: BrowserContext;
let page: Page;

async function signInWithPassword(on: Page) {
  await on.goto('/login');
  await on.getByLabel('Name').fill('Demo');
  await on.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await on.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(on.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
}

async function signInWithTestId(on: Page, as: 'Albert' | 'Someone else') {
  await on.goto('/login');
  await on.getByRole('link', { name: 'Sign in with Test ID' }).click();
  await on.getByRole('link', { name: `Continue as ${as}` }).click();
}

/** A browser behind the sign-in proxy, which names the user in every request. */
async function behindProxy(browser: Browser, name: string) {
  const proxied = await browser.newContext({ extraHTTPHeaders: { 'Remote-User': name } });
  await fixClock(proxied);
  return { proxied, page: await proxied.newPage() };
}

const fits = (on: Page) =>
  on.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight);

test.beforeAll(async ({ browser }) => {
  context = await browser.newContext();
  await fixClock(context);
  page = await context.newPage();
});

test.afterAll(() => context.close());

test('the sign-in page offers Test ID under the password', async () => {
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Sign in with Test ID' })).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: 'screenshots/sign-in-single-sign-on.png' });
});

test('an identity nobody linked does not sign in, and the page says what to do', async () => {
  await signInWithTestId(page, 'Albert');
  await expect(page).toHaveURL(/\/login\?problem=unlinked$/);
  await expect(page.getByRole('alert')).toHaveText(NOT_LINKED);
});

test('signed in with the password, Settings links Test ID through the provider', async () => {
  await signInWithPassword(page);
  await page.goto('/settings');
  await expect(page.getByRole('heading', { name: 'Sign-in', level: 2 })).toBeVisible();
  await page.getByRole('button', { name: /^Link Test ID/ }).click();
  await page.getByRole('link', { name: 'Continue as Albert' }).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(page.getByRole('button', { name: /^Unlink Test ID/ })).toContainText(
    'Linked: you can sign in with Test ID'
  );
  // This browser sends no proxy header, so the proxy row says how to link it.
  await expect(page.getByText('Open Coffee Nerd through your proxy to link it')).toBeVisible();
  expect(await fits(page)).toBe(true);
  await page.screenshot({ path: 'screenshots/settings-single-sign-on.png' });
});

test('once linked, Test ID signs in without the password', async () => {
  await context.clearCookies();
  await signInWithTestId(page, 'Albert');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test('another person at the same provider still does not get in', async () => {
  await context.clearCookies();
  await signInWithTestId(page, 'Someone else');
  await expect(page.getByRole('alert')).toHaveText(NOT_LINKED);
});

test('a callback that this browser did not start signs nobody in', async () => {
  await context.clearCookies();
  await page.goto('/login/oidc/callback?code=made-up&state=made-up');
  await expect(page).toHaveURL(/\/login\?problem=failed$/);
  await expect(page.getByRole('alert')).toHaveText(
    'Signing in with Test ID did not finish. Try again.'
  );
});

test('coming back to the provider answer a second time signs nobody out or in', async () => {
  await context.clearCookies();
  await signInWithTestId(page, 'Albert');
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  // As the Back button would: the provider sends the browser to the callback again.
  await page.goto('/login/oidc/callback?code=used&state=used');
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test('the proxy header signs in only once linked, and only the linked name', async ({
  browser
}) => {
  // Before linking: the proxy's name alone opens nothing.
  const first = await behindProxy(browser, 'albert');
  await first.page.goto('/');
  await expect(first.page).toHaveURL(/\/login$/);

  // Link it from a browser that came through the proxy.
  await signInWithPassword(first.page);
  await first.page.goto('/settings');
  await first.page.getByRole('button', { name: /^Link sign-in proxy/ }).click();
  await expect(first.page.getByRole('button', { name: /^Unlink sign-in proxy/ })).toContainText(
    'Linked: your proxy signs you in as albert'
  );
  await first.proxied.close();

  // A new browser through the proxy opens straight onto Home, and keeps no session of its own.
  const again = await behindProxy(browser, 'albert');
  await again.page.goto('/');
  await expect(again.page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  expect((await again.proxied.cookies()).map((c) => c.name)).not.toContain('session');
  await again.proxied.close();

  // Another name from the proxy does not.
  const other = await behindProxy(browser, 'mallory');
  await other.page.goto('/');
  await expect(other.page).toHaveURL(/\/login$/);
  await other.proxied.close();
});

test('unlinking stops both from signing in', async ({ browser }) => {
  // Still signed in with Test ID from the test before.
  await page.goto('/settings');
  await page.getByRole('button', { name: /^Unlink Test ID/ }).click();
  await expect(page.getByRole('button', { name: /^Link Test ID/ })).toBeVisible();

  const proxied = await behindProxy(browser, 'albert');
  await proxied.page.goto('/settings');
  await proxied.page.getByRole('button', { name: /^Unlink sign-in proxy/ }).click();
  // Signed in by the proxy alone, the browser is signed out the moment the link goes.
  await expect(proxied.page).toHaveURL(/\/login$/);
  await proxied.proxied.close();

  await context.clearCookies();
  await signInWithTestId(page, 'Albert');
  await expect(page.getByRole('alert')).toHaveText(NOT_LINKED);
});
