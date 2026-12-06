import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { seededDatabase } from './installations';
import { fixClock } from './clock';

// Several at once (docs/SPEC.md §3): two accounts, each in its own browser, save shots at the same
// moment, over and over. Every shot is saved, in its own account's journal only, and the server never
// answers with an error (no SQLITE_BUSY in its log would reach a 500).
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);
const EACH = 10;

async function signedIn(browser: Browser, name: string, password: string): Promise<Page> {
  const context = await browser.newContext();
  await fixClock(context);
  const page = await context.newPage();
  await page.goto('/login');
  await page.getByLabel('Name').fill(name);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
  return page;
}

function shotsOf(name: string): { shots: number; beans: string[] } {
  const db = new Database(DATABASE, { readonly: true });
  try {
    const owner = db.prepare('select id from user where name = ?').pluck().get(name);
    return {
      shots: db
        .prepare('select count(*) from shot where owner_id = ?')
        .pluck()
        .get(owner) as number,
      beans: db
        .prepare(
          'select distinct b.name from shot s join recipe r on r.id = s.recipe_id join bean b on b.id = r.bean_id where s.owner_id = ?'
        )
        .pluck()
        .all(owner) as string[]
    };
  } finally {
    db.close();
  }
}

/** Bea, added by the administrator, with her own password and the step-by-step start done. */
async function addBea(browser: Browser): Promise<Page> {
  const admin = await signedIn(browser, 'Demo', 'coffee-nerd');
  await admin.goto('/settings/administration');
  await admin.getByLabel('Name').fill('Bea');
  await admin.getByRole('button', { name: 'Add an account' }).click();
  const oneTimePassword = (await admin.getByRole('status').locator('.password').innerText()).trim();
  await admin.context().close();

  const page = await signedIn(browser, 'Bea', oneTimePassword);
  await page.getByLabel('New password', { exact: true }).fill('lungo-at-night');
  await page.getByLabel('New password again').fill('lungo-at-night');
  await page.getByRole('button', { name: 'Save password' }).click();
  await expect(page.getByText('Step 1 of 5')).toBeVisible();
  await page.getByLabel('Name').fill('Bea’s machine');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Step 2 of 5')).toBeVisible();
  await page.getByLabel('Name').fill('Bea’s grinder');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Step 3 of 5')).toBeVisible();
  await page.getByRole('button', { name: 'Skip' }).click();
  await expect(page.getByText(/^Step 4 of 5/)).toBeVisible();
  for (const [label, value] of [
    ['Dose', '18'],
    ['Yield', '36'],
    ['Grind', '2.5'],
    ['Temperature', '93']
  ]) {
    await page.getByRole('button', { name: new RegExp(`^${label}, .*tap to type$`) }).click();
    await page.getByRole('textbox', { name: label }).fill(value);
    await page.getByRole('textbox', { name: label }).press('Enter');
  }
  await page.getByRole('button', { name: /^Pressure profile/ }).click();
  for (let i = 0; i < 18; i++)
    await page.getByRole('button', { name: 'Flat plus 0.5 bar' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('region', { name: 'Pressure profile' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Step 5 of 5')).toBeVisible();
  await page.getByLabel('Name').fill('Bea’s bean');
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await page.locator('input[name=roastDate]').fill(today);
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page).toHaveURL(/\/shot\/new$/);
  return page;
}

/** Saves the shot form as it is, as the Save shot button sends it, each time as a new shot. */
async function sendShots(page: Page, count: number): Promise<number[]> {
  await page.goto('/shot/new');
  const shot = JSON.parse(await page.locator('input[name=shot]').inputValue());
  const origin = new URL(page.url()).origin;
  return Promise.all(
    Array.from({ length: count }, () =>
      page.request
        .post('/shot/new?/save', {
          form: { shot: JSON.stringify({ ...shot, id: randomUUID() }), from: '' },
          headers: { origin, accept: 'text/html' },
          maxRedirects: 0
        })
        .then((response) => response.status())
    )
  );
}

test('two accounts saving shots at the same moment: every shot is saved, each in its own journal', async ({
  browser
}) => {
  const bea = await addBea(browser);
  const demo = await signedIn(browser, 'Demo', 'coffee-nerd');
  const before = shotsOf('Demo');
  expect(shotsOf('Bea').shots).toBe(0);

  // Both tap Save shot at once, a few times, through the form.
  for (let round = 0; round < 3; round++) {
    await Promise.all([demo.goto('/shot/new'), bea.goto('/shot/new')]);
    await Promise.all(
      [demo, bea].map(async (page) => {
        await page.getByRole('button', { name: 'Save shot' }).click();
        await expect(page.getByRole('status')).toContainText('Shot saved');
      })
    );
  }

  // Then ten each, all sent together, from both browsers at once.
  const statuses = await Promise.all([sendShots(demo, EACH), sendShots(bea, EACH)]);
  expect(statuses.flat()).toEqual(Array(2 * EACH).fill(303));

  // A save the phone kept to send later (the shot queue) may land a moment after its "Shot saved".
  await expect.poll(() => shotsOf('Demo').shots).toBe(before.shots + 3 + EACH);
  await expect.poll(() => shotsOf('Bea')).toEqual({ shots: 3 + EACH, beans: ['Bea’s bean'] });
  expect(shotsOf('Demo').beans).not.toContain('Bea’s bean');

  // Each journal shows its own shots only.
  await bea.goto('/journal');
  await expect(bea.getByText('Bea’s bean').first()).toBeVisible();
  for (const name of before.beans) await expect(bea.getByText(name)).toHaveCount(0);
  await demo.goto('/journal');
  await expect(demo.getByText('Bea’s bean')).toHaveCount(0);

  await Promise.all([demo.context().close(), bea.context().close()]);
});
