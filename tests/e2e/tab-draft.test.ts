import Database from 'better-sqlite3';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { seededDatabase } from './installations';
import { fixClock, testNow } from './clock';

// The shot form's draft: what is being entered survives a reload and closing the
// app; Save and Back end it; another bean starts a new shot again. Its own installation: the shot it
// saves and the bean it adds are deleted again.
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);
const SECOND_BEAN = '01999999-0000-7000-8000-00000000d4af';

let context: BrowserContext;
let page: Page;

const grind = () => page.getByRole('button', { name: /^Grind, .*tap to type$/ }).innerText();
const time = () => page.getByRole('button', { name: /^Time, .*tap to type$/ }).innerText();
const drafts = () => page.evaluate(() => localStorage.getItem('coffee-nerd-drafts'));

async function newShot() {
  await page.goto('/shot/new');
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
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
  const d = new Database(DATABASE, { readonly: true });
  appState = d.prepare('select * from app_state').get() as Record<string, unknown>;
  // A shot saved here may use up a bag: the beans are put back as they were too.
  beans = d.prepare('select * from bean').all() as Record<string, unknown>[];
  d.close();
  // A second open bean to switch to, removed again at the end.
  const w = new Database(DATABASE);
  const { o } = w.prepare('select owner_id as o from bean limit 1').get() as { o: string };
  const now = testNow();
  w.prepare(
    `insert into bean (id, owner_id, name, roast_date, status, created_at, updated_at)
     values (?, ?, 'Kiambu AA', '2026-10-01', 'open', ?, ?)`
  ).run(SECOND_BEAN, o, now, now);
  w.close();
  // The edit tests need a saved shot: one is saved here and deleted again at the end.
  await page.goto('/shot/new');
  await page.getByRole('button', { name: /^Time, .*tap to type$/ }).click();
  await page.getByRole('textbox', { name: 'Time' }).fill('28');
  await page.getByRole('textbox', { name: 'Time' }).press('Enter');
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  added = newestId();
});

test.afterAll(async () => {
  await context.close();
  // The shot saved here is deleted again, with a recipe it alone used.
  const d = new Database(DATABASE);
  if (added) {
    d.prepare('delete from shot_tag where shot_id = ?').run(added);
    d.prepare('delete from shot where id = ?').run(added);
  }
  d.prepare(
    'delete from recipe where id not in (select recipe_id from shot) and id not in (select brew_next_recipe_id from app_state where brew_next_recipe_id is not null)'
  ).run();
  const { user_id, ...rest } = appState;
  const columns = Object.keys(rest);
  d.prepare(
    `update app_state set ${columns.map((c) => `${c} = ?`).join(', ')} where user_id = ?`
  ).run(...columns.map((c) => rest[c]), user_id);
  d.prepare('delete from bean where id = ?').run(SECOND_BEAN);
  for (const { id, ...bean } of beans) {
    const keys = Object.keys(bean);
    d.prepare(`update bean set ${keys.map((c) => `${c} = ?`).join(', ')} where id = ?`).run(
      ...keys.map((c) => bean[c]),
      id
    );
  }
  d.close();
});

let prefilled = '';
let added: string | null = null;
let appState: Record<string, unknown> = {};
let beans: Record<string, unknown>[] = [];
const newestId = () => {
  const d = new Database(DATABASE, { readonly: true });
  const { id } = d.prepare('select id from shot order by brewed_at desc limit 1').get() as {
    id: string;
  };
  d.close();
  return id;
};

test('a new shot survives a reload and closing the app; Back ends it', async () => {
  await newShot();
  prefilled = await grind();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  const entered = await grind();
  expect(entered).not.toBe(prefilled);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
  expect(await grind()).toBe(entered);
  // Closing the app and opening it again.
  await page.close();
  page = await context.newPage();
  await newShot();
  expect(await grind()).toBe(entered);
  await page.getByRole('link', { name: 'Back without saving' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  await newShot();
  expect(await grind()).toBe(prefilled);
  expect(await drafts()).toBeNull();
});

test("the phone's back gesture ends the draft too", async () => {
  await page.goto('/');
  await page.getByRole('link', { name: 'New shot' }).click();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  expect(await drafts()).not.toBeNull();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  expect(await drafts()).toBeNull();
  await newShot();
  expect(await grind()).toBe(prefilled);
});

test('another bean starts the new shot again, without the draft', async () => {
  await newShot();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  const chooseBean = async (name: string) => {
    await page
      .getByRole('button', { name: /choose another bean/ })
      .click({ position: { x: 22, y: 10 } });
    await page.getByRole('region', { name: 'Choose a bean' }).getByRole('button', { name }).click();
    await expect(
      page.getByRole('button', { name: new RegExp(`^${name}.*, choose another bean$`) })
    ).toBeVisible();
  };
  await chooseBean('Kiambu AA');
  await chooseBean('Guji Hambela');
  expect(await grind()).toBe(prefilled);
});

test('picking the bean already chosen keeps the draft', async () => {
  await newShot();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  const entered = await grind();
  const bean = page.getByRole('button', { name: /choose another bean/ });
  const name = (await bean.getAttribute('aria-label'))!.split(' · ')[0].split(',')[0];
  await bean.click({ position: { x: 22, y: 10 } });
  await page.getByRole('region', { name: 'Choose a bean' }).getByRole('button', { name }).click();
  await expect(page.getByRole('region', { name: 'Choose a bean' })).toBeHidden();
  await expect.poll(drafts).not.toBeNull();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
  expect(await grind()).toBe(entered);
  await page.getByRole('link', { name: 'Back without saving' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test('an edit survives a reload; Save ends it', async () => {
  const db = new Database(DATABASE, { readonly: true });
  const { id } = db.prepare('select id from shot order by brewed_at desc limit 1').get() as {
    id: string;
  };
  db.close();
  await page.goto(`/journal/${id}/edit`);
  const before = await time();
  await page.getByRole('button', { name: 'Time plus 1 second' }).click();
  const entered = await time();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Edit shot' })).toBeVisible();
  expect(await time()).toBe(entered);
  // The new shot's form is apart from it.
  await newShot();
  expect(await grind()).toBe(prefilled);
  await page.goto(`/journal/${id}/edit`);
  expect(await time()).toBe(entered);
  // Put back as it was, and saved: nothing is left over.
  await page.getByRole('button', { name: 'Time minus 1 second' }).click();
  expect(await time()).toBe(before);
  await page.getByRole('button', { name: 'Time plus 1 second' }).click();
  await page.getByRole('button', { name: 'Time minus 1 second' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('heading', { name: 'Edit shot' })).toHaveCount(0);
  expect(await drafts()).toBeNull();
});

test('an edit draft made with another bean opens on that bean again', async () => {
  const id = newestId();
  await page.goto(`/journal/${id}/edit`);
  await page.getByRole('button', { name: 'Time plus 1 second' }).click();
  const entered = await time();
  await page
    .getByRole('button', { name: /choose another bean/ })
    .click({ position: { x: 22, y: 10 } });
  await page
    .getByRole('region', { name: 'Choose a bean' })
    .getByRole('button', { name: 'Kiambu AA' })
    .click();
  const kiambu = page.getByRole('button', { name: /^Kiambu AA.*, choose another bean$/ });
  await expect(kiambu).toBeVisible();
  // Reloaded with the bean in its address.
  await page.reload();
  await expect(kiambu).toBeVisible();
  expect(await time()).toBe(entered);
  // Opened again without the bean in its address.
  await page.goto(`/journal/${id}/edit`);
  await expect(kiambu).toBeVisible();
  expect(await time()).toBe(entered);
  await page.getByRole('link', { name: 'Back without saving' }).click();
  expect(await drafts()).toBeNull();
});

test('a waiting shot keeps its values and the bean chosen for it', async () => {
  await page.goto('/journal');
  await context.setOffline(true);
  await page.getByRole('link', { name: 'New shot' }).click();
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('heading', { name: 'Journal' })).toBeVisible();
  await page.locator('main .item').first().getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Edit shot' })).toBeVisible();
  await page.getByRole('button', { name: 'Time plus 1 second' }).click();
  const entered = await time();
  await page
    .getByRole('button', { name: /choose another bean/ })
    .click({ position: { x: 22, y: 10 } });
  await page
    .getByRole('region', { name: 'Choose a bean' })
    .getByRole('button', { name: 'Kiambu AA' })
    .click();
  const kiambu = page.getByRole('button', { name: /^Kiambu AA.*, choose another bean$/ });
  await expect(kiambu).toBeVisible();
  // It stays on the bean chosen, with the values entered.
  await page.waitForTimeout(500);
  await expect(kiambu).toBeVisible();
  expect(await time()).toBe(entered);
  // Deleted again: it was only on the phone.
  await page.getByRole('button', { name: 'Delete shot' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this shot' })
    .getByRole('button', { name: 'Delete shot' })
    .click();
  await expect(page.getByRole('heading', { name: 'Journal' })).toBeVisible();
  await context.setOffline(false);
  expect(await drafts()).toBeNull();
});

test('a draft whose Save already reached the server saves its values on that same shot', async () => {
  const count = () => {
    const d = new Database(DATABASE, { readonly: true });
    const { n } = d.prepare('select count(*) as n from shot').get() as { n: number };
    d.close();
    return n;
  };
  const grindOf = (id: string) => {
    const d = new Database(DATABASE, { readonly: true });
    const { grind } = d
      .prepare('select r.grind from shot s join recipe r on r.id = s.recipe_id where s.id = ?')
      .get(id) as {
      grind: number;
    };
    d.close();
    return grind;
  };
  const savedGrind = grindOf(added!);
  // The app closed after Save reached the server, before the draft ended: the draft has the id of a
  // shot the server has.
  await newShot();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  await page.evaluate((savedId) => {
    const stored = JSON.parse(localStorage.getItem('coffee-nerd-drafts')!);
    stored[0].shot.id = savedId;
    localStorage.setItem('coffee-nerd-drafts', JSON.stringify(stored));
  }, added!);
  const before = count();
  await page.reload();
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  expect(count()).toBe(before);
  expect(grindOf(added!)).toBe(savedGrind + 100);
});

test("deleting a shot ends its edit form's draft", async () => {
  await page.goto(`/journal/${added}/edit`);
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  expect(await drafts()).not.toBeNull();
  await page.getByRole('button', { name: 'Delete shot' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this shot' })
    .getByRole('button', { name: 'Delete shot' })
    .click();
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible();
  expect(await drafts()).toBeNull();
  added = null;
});

test('on a short phone the form scrolls, and Setup and Tasting stay in view', async () => {
  await page.setViewportSize({ width: 412, height: 600 });
  try {
    await newShot();
    const inView = async (name: string) => {
      const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
      const save = (await page.getByRole('button', { name: 'Save shot' }).boundingBox())!;
      return box.y >= 0 && box.y + box.height <= save.y;
    };
    // Scrolled to the end and back, they stay above Save.
    for (const to of ['end', 'start'] as const) {
      await page.locator('main').evaluate((m, where) => {
        m.scrollTop = where === 'end' ? m.scrollHeight : 0;
      }, to);
      expect(await inView('Setup')).toBe(true);
      expect(await inView('Tasting')).toBe(true);
    }
    await page.screenshot({ path: 'screenshots/ShotFormShort.png' });
  } finally {
    await page.setViewportSize({ width: 412, height: 915 });
  }
});

test('signing out leaves no draft on the phone', async () => {
  await newShot();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  expect(await drafts()).not.toBeNull();
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect(await drafts()).toBeNull();
});
