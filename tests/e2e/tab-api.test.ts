import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { fixClock } from './clock';

// The read-only API (docs/SPEC.md §8): Settings › API token makes a token shown once; the API answers
// only to it, never to the session cookie, and not once it is revoked. Its own installation.
test.describe.configure({ mode: 'serial' });

let context: BrowserContext;
let page: Page;
let token = '';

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

test('ApiToken: Settings opens the API token page, with the address to read', async () => {
  await page.goto('/settings');
  await page.getByRole('link', { name: /^API token/ }).click();
  await expect(page.getByRole('heading', { name: 'API token', level: 1 })).toBeVisible();
  await expect(page.getByText(/^http:\/\/localhost:\d+\/api\/v1\/summary$/)).toBeVisible();
  await expectNoPageScroll();
  await screenshot('ApiToken');
});

test('ApiTokenNew: a new token is shown once', async () => {
  await page.getByRole('button', { name: 'Create token' }).click();
  await expect(page.getByText('It is shown only this once.', { exact: false })).toBeVisible();
  token = (await page.locator('.token').textContent())!.trim();
  expect(token).toMatch(/^cn_[\w-]{43}$/);
  await expectNoPageScroll();
  await screenshot('ApiTokenNew');
});

test('the API answers to the token with the bean on Home', async ({ request }) => {
  const response = await request.get('/api/v1/summary', {
    headers: { authorization: `Bearer ${token}` }
  });
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('no-store');
  expect(await response.json()).toMatchObject({
    bean: { name: 'Guji Hambela' },
    lastShot: null
  });
});

test('without the token the API answers nothing, also with a session cookie', async ({
  request
}) => {
  expect((await request.get('/api/v1/summary')).status()).toBe(401);
  expect(
    (
      await request.get('/api/v1/summary', { headers: { authorization: 'Bearer cn_wrong' } })
    ).status()
  ).toBe(401);
  // The signed-in browser's own cookie is not a way in.
  expect((await page.request.get('/api/v1/summary')).status()).toBe(401);
});

test('the page then says when the token was used; revoking it stops it', async ({ request }) => {
  await page.getByRole('link', { name: 'Done' }).click();
  await expect(page.getByText(/^Made Today \d\d:\d\d · last used Today \d\d:\d\d$/)).toBeVisible();
  await page.getByRole('button', { name: 'Revoke token' }).click();
  await expect(page.getByText(/^Token revoked/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create token' })).toBeVisible();
  const response = await request.get('/api/v1/summary', {
    headers: { authorization: `Bearer ${token}` }
  });
  expect(response.status()).toBe(401);
});
