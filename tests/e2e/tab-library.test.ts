import Database from 'better-sqlite3';
import { expect, test, type Page } from '@playwright/test';
import { bestRecipe } from '../../src/lib/domain/best-recipe';
import { seededDatabase } from './installations';
import { openPage } from './clock';

// The Library tab on the shots logged by shot-form.test.ts and shot-journal.test.ts, which run
// first (files run in name order, one worker). Each screen is saved to screenshots/.
test.describe.configure({ mode: 'serial' });

const DATABASE = seededDatabase(import.meta.url);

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

async function screenshot(name: string) {
  await page.evaluate(() => document.fonts.ready);
  await settled();
  await page.screenshot({ path: `screenshots/${name}.png` });
}

/** The open bags on Beans: rows of the Open card (finished ones are greyed rows below). */
const openBeans = () => page.getByRole('main').locator('.row:not(.finished)');

test('Beans: the Library tab opens Library, and Beans is one of its doors', async () => {
  const bar = page.getByRole('navigation', { name: 'Main' });
  await bar.getByRole('link', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: /^Beans/ }).click();
  await expect(page.getByRole('heading', { name: 'Beans', level: 1 })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Library' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('link', { name: 'Back to Library' })).toBeVisible();

  // Open beans as rows of one card with their roast age, origin and numbers; shot-form.test.ts
  // added a second open bean.
  const cards = openBeans();
  const open = await cards.count();
  await expect(page.getByRole('region', { name: 'Open' })).toContainText(
    `${open} ${open === 1 ? 'bag' : 'bags'}`
  );
  const card = cards.filter({ hasText: 'Guji Hambela' });
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('days');
  await expect(card).toContainText('Nordlys Roasters · Ethiopia · Natural');
  // Dots between the numbers, then grams left (shot-form.test.ts gives the bean a bag weight).
  await expect(card.locator('.numbers')).toHaveText(
    /^\d+ recipes?\s*·\s*\d+ shots?(\s*·\s*\d+ g left)?\s*$/
  );
  // The best recipe's score with its spread beside the numbers.
  await expect(card.locator('.best, .not-rated')).toHaveText(
    /^(\d+(\.\d)?\s*(± \d+\.\d|1 rated)?|Not rated yet)$/
  );
  await expect(page.getByRole('heading', { name: /Finished/ })).toHaveCount(0);
  await expectNoPageScroll();
  await screenshot('Beans');
});

test('AddBean: name and roast date are required', async () => {
  await page.getByRole('link', { name: 'Add bean' }).click();
  await expect(page.getByRole('heading', { name: 'Add bean', level: 1 })).toBeVisible();
  await expect(page.getByText('Not set')).toHaveCount(2); // country and roast date
  await page.getByRole('button', { name: 'Add bean' }).click();
  await expect(page.getByRole('alert')).toHaveText(['Name is required', 'Roast date is required']);
  await expectNoPageScroll();
});

test('AddBean: tapping the chosen process or roast level again clears it', async () => {
  const washed = page.getByRole('button', { name: 'Washed' });
  await washed.click();
  await expect(washed).toHaveAttribute('aria-pressed', 'true');
  await washed.click();
  await expect(washed).toHaveAttribute('aria-pressed', 'false');
  const dark = page.getByRole('radio', { name: 'Dark' });
  await dark.click();
  await expect(dark).toHaveAttribute('aria-checked', 'true');
  await dark.click();
  await expect(dark).toHaveAttribute('aria-checked', 'false');
});

test('AddBean: Country opens a sheet with a search', async () => {
  await page.getByRole('button', { name: /Country, not set/ }).click();
  // Screen 32: countries A–Z under a rounded search field; the chosen one is ticked.
  await expect(page.getByRole('button', { name: 'Afghanistan' })).toBeVisible();
  await screenshot('BeanCountry');
  await page.getByLabel('Search countries').fill('ken');
  await page.getByRole('button', { name: 'Kenya' }).click();
  await expect(page.getByRole('button', { name: /Country, Kenya/ })).toBeVisible();
});

test('AddBean: "Same as before" fills the form from an earlier bean', async () => {
  await page.getByRole('button', { name: /Same as before/ }).click();
  await expect(page.getByRole('heading', { name: 'Same as before' })).toBeVisible();
  await screenshot('BeanSameAsBefore');
  await page.getByRole('button', { name: /Guji Hambela/ }).click();
  await expect(page.getByText('Same as Guji Hambela')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Guji Hambela');
  // The × undoes the choice, then it is picked again.
  await page.getByRole('link', { name: 'Not a re-buy' }).click();
  await expect(page.getByText('Same as before')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('');
  await page.getByRole('button', { name: /Same as before/ }).click();
  await page.getByRole('button', { name: /Guji Hambela/ }).click();
  await expect(page.getByLabel('Name')).toHaveValue('Guji Hambela');
  await expect(page.getByLabel('Roaster')).toHaveValue('Nordlys Roasters');
  await expect(page.getByRole('button', { name: /Country, Ethiopia/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Natural' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  // Roast date and bag weight are new.
  await expect(page.getByLabel('Bag weight')).toHaveValue('');
  // Screen 33: a refused save keeps the re-buy and what was typed.
  await page.getByLabel('Region').fill('Guji Hambela');
  await page.getByRole('button', { name: 'Add bean' }).click();
  await expect(page.getByText('Roast date is required')).toBeVisible();
  await expect(page.getByText('Same as Guji Hambela')).toBeVisible();
  await expect(page.getByLabel('Region')).toHaveValue('Guji Hambela');
  await expect(page.getByLabel('Variety')).toHaveValue('Heirloom');
  await screenshot('BeanRebuy');
  await page.getByLabel('Region').fill('Guji');
  const twoDaysAgo = await page.evaluate(() => {
    const d = new Date(Date.now() - 2 * 86_400_000);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await page.locator('input[name=roastDate]').fill(twoDaysAgo);
  await expect(page.getByText('2 days ago')).toBeVisible();
  await expectNoPageScroll();
  await screenshot('AddBean');
});

test('the re-buy is added, and its first shot starts from the earlier bag’s best recipe', async () => {
  await page.getByRole('button', { name: 'Add bean' }).click();
  // The new bean's page opens; it has no shots yet.
  await expect(page.getByRole('heading', { name: 'Guji Hambela', level: 1 })).toBeVisible();
  await expect(page.getByText('No shots yet')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Numbers' })).toContainText('Not rated yet');
  await page.getByRole('link', { name: 'Back to Beans' }).click();
  await expect(openBeans().filter({ hasText: 'Guji Hambela' })).toHaveCount(2);

  // The earlier bag's best recipe, worked out from the test database.
  const db = new Database(DATABASE, { readonly: true });
  const earlier = db
    .prepare("select id from bean where name = 'Guji Hambela' order by created_at limit 1")
    .get() as { id: string };
  const shots = db
    .prepare(
      'select r.id as recipeId, r.grind, s.time, s.score, s.brewed_at as brewedAt from shot s join recipe r on r.id = s.recipe_id where r.bean_id = ?'
    )
    .all(earlier.id) as {
    recipeId: string;
    grind: number;
    score: number | null;
    brewedAt: number;
  }[];
  db.close();
  const recipeIds = [...new Set(shots.map((s) => s.recipeId))];
  const best = bestRecipe(
    recipeIds.map((recipeId) => ({ recipeId, shots: shots.filter((s) => s.recipeId === recipeId) }))
  )!;
  const ofBest = shots
    .filter((s) => s.recipeId === best.recipeId)
    .sort((a, b) => b.brewedAt - a.brewedAt);
  const { grind, time } = ofBest[0];
  expect(time).not.toBeNull(); // From My setup the time would be empty, so this tells them apart.

  await page.getByRole('link', { name: 'New shot' }).click();
  await page
    .getByRole('button', { name: /choose another bean/ })
    .click({ position: { x: 22, y: 10 } });
  // The newest bean comes first: the re-buy.
  await page
    .getByRole('region', { name: 'Choose a bean' })
    .getByRole('button', { name: /Guji Hambela/ })
    .first()
    .click();
  await expect(
    page
      .getByRole('region', { name: 'Core values' })
      .locator('.cn-value-card', { hasText: 'Grind' })
  ).toContainText((grind / 1000).toFixed(1));
  // Yield and time from that recipe's latest shot.
  await expect(
    page.getByRole('region', { name: 'Core values' }).locator('.cn-value-card', { hasText: 'Time' })
  ).toContainText((time! / 1000).toFixed(1));
  await page.goBack();
});

test('Edit bean is the form filled in, without "Same as before"', async () => {
  const db = new Database(DATABASE, { readonly: true });
  const latest = db
    .prepare("select id from bean where name = 'Guji Hambela' order by created_at desc limit 1")
    .get() as { id: string };
  db.close();
  await page.goto(`/library/beans/${latest.id}/edit`);
  await expect(page.getByRole('heading', { name: 'Edit bean', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: /Same as before/ })).toHaveCount(0);
  await expect(page.getByLabel('Name')).toHaveValue('Guji Hambela');
  await expect(page.getByText('2 days ago')).toBeVisible();
  // This bag has no shots yet, so it can be deleted.
  await expect(page.getByRole('button', { name: 'Delete bean' })).toBeVisible();
  await expectNoPageScroll();
  await page.getByLabel('Bag weight').fill('1,000');
  await page.getByRole('button', { name: 'Save changes' }).click();
  // Back to the bean's page.
  await expect(page.getByRole('heading', { name: 'Guji Hambela', level: 1 })).toBeVisible();
  await page.getByRole('link', { name: 'Back to Beans' }).click();
  // "1,000" is a thousand grams (shown without a separator, like other quantities).
  await expect(openBeans().filter({ hasText: '1000 g left' })).toHaveCount(1);
});

test('a bean without shots can be deleted; one with shots cannot', async () => {
  const db = new Database(DATABASE, { readonly: true });
  const [earliest, latest] = (
    db.prepare("select id from bean where name = 'Guji Hambela' order by created_at").all() as {
      id: string;
    }[]
  ).map((b) => b.id);
  db.close();
  await page.goto(`/library/beans/${earliest}/edit`);
  await expect(page.getByRole('heading', { name: 'Edit bean', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Delete bean' })).toHaveCount(0);

  await page.goto(`/library/beans/${latest}/edit`);
  await page.getByRole('button', { name: 'Delete bean' }).click();
  await expect(page.getByRole('heading', { name: 'Delete this bean?' })).toBeVisible();
  // Deleting is red, keeping amber, and the dialog has a line outline.
  const confirm = page.getByRole('dialog', { name: 'Delete this bean' });
  await expect(confirm.getByRole('button', { name: 'Delete bean' })).toHaveClass(/cn-btn-danger/);
  await expect(confirm.getByRole('button', { name: 'Keep it' })).toHaveClass(/cn-btn-primary/);
  await expect(confirm).toHaveCSS('border-top-width', '1px');
  await screenshot('BeanDelete');
  await page.getByRole('button', { name: 'Keep it' }).click();
  await expect(page.getByRole('heading', { name: 'Delete this bean?' })).toBeHidden();
  await page.getByRole('button', { name: 'Delete bean' }).click();
  await page
    .getByRole('dialog', { name: 'Delete this bean' })
    .getByRole('button', { name: 'Delete bean' })
    .click();
  await expect(page.getByRole('heading', { name: 'Beans', level: 1 })).toBeVisible();
  await expect(openBeans().filter({ hasText: 'Guji Hambela' })).toHaveCount(1);
});

const earliestGuji = () => openBeans().filter({ hasText: 'Guji Hambela' }).last();

test('BeanDetail: about, numbers and recipes best first', async () => {
  await earliestGuji().click();
  await expect(page.getByRole('heading', { name: 'Guji Hambela', level: 1 })).toBeVisible();
  const about = page.getByRole('region', { name: 'About this bean' });
  await expect(about).toContainText('since roast');
  await expect(about).toContainText('Nordlys Roasters');
  await expect(about).toContainText('Ethiopia · Guji · Natural');
  await expect(about).toContainText(/Roasted \d+ \w+ · Open/);
  await expect(page.getByText('Best first')).toBeVisible();
  const recipes = page.locator('.recipe');
  expect(await recipes.count()).toBeGreaterThan(1);
  await expect(recipes.first().locator('.recipe-open')).toHaveAttribute(
    'aria-label',
    /^Grind \S+ · /
  );
  // A recipe's score is its average over its spread, never its one best shot.
  await expect(recipes.first().locator('.best .soft')).toHaveText(/^(± \d+\.\d|1 rated)$/);
  await expect(page.getByRole('button', { name: 'Mark as finished' })).toBeVisible();
  await expectNoPageScroll();
});

test('Brew next marks one recipe; tapping again clears it', async () => {
  const first = page.locator('.recipe').first();
  await first.getByRole('button', { name: 'Brew this recipe next' }).click();
  await expect(first).toContainText('Next shot starts here');
  await expectNoPageScroll();
  await screenshot('BeanDetail');
  await first.getByRole('button', { name: 'Brewing next. Tap to undo' }).click();
  await expect(first).not.toContainText('Next shot starts here');
});

test('a recipe opens the Journal filtered to it', async () => {
  const title = (await page.locator('.recipe-open').first().getAttribute('aria-label'))!;
  await page.locator('.recipe-open').first().click();
  await expect(page.getByRole('heading', { name: 'Journal', level: 1 })).toBeVisible();
  expect(page.url()).toMatch(/bean=.+&recipe=.+/);
  const grind = title.match(/^Grind (\S+)/)![1];
  for (const row of await page.getByRole('main').getByRole('link').all())
    await expect(row).toContainText(grind);
  await page.goBack();
});

test('finish by hand, Undo, finish again and Reopen', async () => {
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await expect(page.getByRole('status')).toContainText('Guji Hambela is finished');
  await screenshot('BeanFinished');
  await expect(page.getByRole('region', { name: 'About this bean' })).toContainText('Finished');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Mark as finished' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'About this bean' })).toContainText('Open');

  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
  await page.getByRole('button', { name: 'Reopen' }).click();
  await expect(page.getByRole('button', { name: 'Mark as finished' })).toBeVisible();
});

test('Brew next on a finished bean reopens it', async () => {
  await page.getByRole('button', { name: 'Mark as finished' }).click();
  await expect(page.getByRole('button', { name: 'Reopen' })).toBeVisible();
  const first = page.locator('.recipe').first();
  await first.getByRole('button', { name: 'Brew this recipe next' }).click();
  await expect(page.getByRole('status')).toContainText('Guji Hambela is open again');
  await expect(page.getByRole('button', { name: 'Mark as finished' })).toBeVisible();
  await expect(first).toContainText('Next shot starts here');
  // Leave no mark behind.
  await first.getByRole('button', { name: 'Brewing next. Tap to undo' }).click();
});

test('Library: four doors', async () => {
  await page.goto('/library');
  await expect(page.getByText('The nerdy basement')).toBeVisible();
  await expect(page.getByRole('link', { name: /^Beans .*open/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Gear .*items/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Brew prep .*routine/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Tags .*flavor notes/ })).toBeVisible();
  await expectNoPageScroll();
  await screenshot('Library');
});

test('GearMethods: a row per brew method, then the grinders', async () => {
  await page.getByRole('link', { name: /^Gear/ }).click();
  await expect(page.getByRole('heading', { name: 'Gear', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Espresso\s*1 machine · 1 basket/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Espresso/ })).toContainText('My setup ready');
  await expect(page.getByRole('link', { name: /^Pour over\s*No dripper yet/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Cold brew\s*No brewer yet/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Grinders\s*1 grinder/ })).toBeVisible();
  await expectNoPageScroll();
  await screenshot('GearMethods');
});

test('Equipment: My setup on top, the method’s gear by kind with the Default chip', async () => {
  await page.getByRole('link', { name: /^Espresso/ }).click();
  await expect(page.getByRole('heading', { name: 'Espresso', level: 1 })).toBeVisible();
  const setup = page.getByRole('region', { name: 'My setup' });
  await expect(setup).toContainText('Lelit Bianca');
  await expect(setup).toContainText('Timemore 064S');
  await expect(setup).toContainText('VST · 18 g');
  await expect(setup).toContainText('Daily routine');
  await expect(setup).toContainText(/Dose\s*\d+\.\d\s*g/);
  for (const group of ['Machines', 'Baskets'])
    await expect(page.getByRole('heading', { name: group })).toBeVisible();
  // Grinders are every method's: they have a section of their own.
  await expect(page.getByRole('heading', { name: 'Grinders' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Lelit Bianca Semi-auto.*Default/ })).toBeVisible();
  await expectNoPageScroll();
  await screenshot('Equipment');
});

test('GearDetail: switching a feature off changes what the machine can do', async () => {
  await page.getByRole('link', { name: /^Lelit Bianca/ }).click();
  await expect(page.getByRole('heading', { name: 'Machine', level: 1 })).toBeVisible();
  await expect(page.getByText('Used in My setup · choose another default first')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Archive' })).toHaveCount(0);
  await expectNoPageScroll();
  await screenshot('GearDetail');
  // A low bar phase switched off would leave the machine for good, so this uses Preinfusion.
  await page.getByRole('switch', { name: 'Preinfusion' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Espresso', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Lelit Bianca/ })).toContainText(
    'Semi-auto · Low bar start, low bar end'
  );
  await expect(page.getByRole('link', { name: /^Lelit Bianca/ })).not.toContainText('Preinfusion');
  // Switch it back, so the reference setup stays as it was.
  await page.getByRole('link', { name: /^Lelit Bianca/ }).click();
  await page.getByRole('switch', { name: 'Preinfusion' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Espresso', level: 1 })).toBeVisible();
});

test('GrinderDetail: the dial and its preview', async () => {
  await page.goto('/library/gear/grinders');
  await expect(page.getByRole('link', { name: /^Timemore 064S.*Default/ })).toBeVisible();
  await page.getByRole('link', { name: /^Timemore 064S/ }).click();
  await expect(page.getByRole('heading', { name: 'Grinder', level: 1 })).toBeVisible();
  await expect(page.getByText('Shot form › Grind')).toBeVisible();
  await expect(page.getByText(/Range 0\.0–16\.0/)).toBeVisible();
  await expect(page.getByLabel('Step interval')).toHaveValue('0.1');
  await expectNoPageScroll();
  await screenshot('GrinderDetail');
  // Any typed step interval is what − and + move by.
  await page.getByLabel('Step interval').fill('0.25');
  await page.getByLabel('Step interval').blur();
  await expect(page.locator('.cn-step__amt').first()).toHaveText('0.25');
  await page.getByLabel('Step interval').fill('0');
  await page.getByLabel('Step interval').blur();
  await expect(page.getByLabel('Step interval')).toHaveValue('0.25');
  await page.getByRole('link', { name: 'Back to Grinders' }).click();
  await expect(page.getByRole('heading', { name: 'Grinders', level: 1 })).toBeVisible();
});

test('BasketDetail: add a basket by brand and size, then archive it', async () => {
  await page.goto('/library/gear/espresso');
  await page.getByRole('link', { name: /^VST · 18 g/ }).click();
  await expect(page.getByRole('heading', { name: 'Basket', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Brand')).toHaveValue('VST');
  await expect(page.getByText('Fits Lelit Bianca')).toBeVisible();
  await expectNoPageScroll();
  await screenshot('BasketDetail');
  await page.getByRole('link', { name: 'Back to Espresso' }).click();

  await page.getByRole('button', { name: 'Add gear' }).click();
  // Screen 36: one row per kind of the method.
  await expect(page.getByRole('heading', { name: 'Add espresso gear' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Grinder' })).toHaveCount(0);
  await screenshot('GearAdd');
  await page.getByRole('button', { name: 'Basket' }).click();
  await expect(page.getByRole('heading', { name: 'Add basket', level: 1 })).toBeVisible();
  // Screen 39: adding is a task with × to close.
  await expect(page.getByRole('link', { name: 'Close without saving' })).toBeVisible();
  // A new basket starts as a precision double for 58 mm.
  await expect(page.getByRole('radio', { name: 'Precision' })).toHaveAttribute(
    'aria-checked',
    'true'
  );
  await expect(page.getByRole('radio', { name: 'Double' })).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: 'Add basket' }).click();
  await expect(page.getByRole('alert')).toHaveText('Brand is required');
  await screenshot('BasketNew');
  await page.getByLabel('Brand').fill('IMS');
  await page.getByLabel('Size', { exact: true }).fill('20');
  await page.getByLabel('Size', { exact: true }).blur();
  await page.getByRole('button', { name: 'Add basket' }).click();
  await expect(page.getByRole('heading', { name: 'Espresso', level: 1 })).toBeVisible();
  const ims = page.getByRole('link', { name: /^IMS · 20 g/ });
  await expect(ims).toContainText('Precision · 58 mm');

  await ims.click();
  await page.getByRole('button', { name: 'Archive' }).click();
  await expect(page.getByRole('heading', { name: 'Archive this basket?' })).toBeVisible();
  // Archiving is red, keeping amber.
  const archive = page.getByRole('dialog', { name: 'Archive this basket' });
  await expect(archive.getByRole('button', { name: 'Archive' })).toHaveClass(/cn-btn-danger/);
  await expect(archive.getByRole('button', { name: 'Keep it' })).toHaveClass(/cn-btn-primary/);
  await screenshot('GearArchive');
  await page
    .getByRole('dialog', { name: 'Archive this basket' })
    .getByRole('button', { name: 'Archive' })
    .click();
  await expect(page.getByRole('heading', { name: 'Espresso', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: /^IMS/ })).toHaveCount(0);

  // The Archived row at the end of Gear lists it, and Restore brings it back.
  await page.getByRole('link', { name: 'Back to Gear' }).click();
  await page.getByRole('link', { name: /^Archived · \d+/ }).click();
  await expect(page.getByRole('heading', { name: 'Archived', level: 1 })).toBeVisible();
  await expect(page.getByRole('main')).toContainText('IMS · 20 g');
  await expectNoPageScroll();
  await screenshot('GearArchived');
  await page.getByRole('button', { name: 'Restore IMS · 20 g' }).click();
  await expect(page.getByRole('button', { name: 'Restore IMS · 20 g' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to Gear' }).click();
  await page.getByRole('link', { name: /^Espresso/ }).click();
  await expect(page.getByRole('link', { name: /^IMS · 20 g/ })).toBeVisible();
  // Archived again, so the reference setup stays as it was.
  await page.getByRole('link', { name: /^IMS · 20 g/ }).click();
  await page.getByRole('button', { name: 'Archive' }).click();
  await page
    .getByRole('dialog', { name: 'Archive this basket' })
    .getByRole('button', { name: 'Archive' })
    .click();
  await expect(page.getByRole('link', { name: /^IMS/ })).toHaveCount(0);
});

test('your own feature appears on More › Setup', async () => {
  await page.goto('/library/gear/espresso');
  await page.getByRole('link', { name: /^Lelit Bianca/ }).click();
  await page.getByRole('button', { name: 'Add your own feature' }).click();
  const sheet = page.getByRole('region', { name: 'Add your own feature' });
  await sheet.getByLabel('Name').fill('Bloom pause');
  await sheet.getByRole('radio', { name: 'Seconds' }).click();
  await sheet.getByRole('button', { name: 'Add feature' }).click();
  await page.getByRole('button', { name: 'Add your own feature' }).click();
  await sheet.getByLabel('Name').fill('Water');
  await sheet.getByRole('radio', { name: 'Pick from a list' }).click();
  await sheet.getByLabel('Option 1').fill('Third wave');
  await sheet.getByLabel('Option 2').fill('Tap');
  await sheet.getByRole('button', { name: 'Add feature' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('heading', { name: 'Espresso', level: 1 })).toBeVisible();

  await page.goto('/shot/new');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  const more = page.getByRole('region', { name: 'Setup', exact: true });
  await expect(more.getByRole('switch', { name: 'Bloom pause' })).toBeVisible();
  // Screen 29: a list feature switched on without an option asks for one before saving.
  await more.getByRole('switch', { name: 'Water' }).click();
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByText('Set Water first.')).toBeVisible();
  await screenshot('MoreOwnFeatures');

  // Edit My setup shows it too, so a new bean can start with it.
  await page.goto('/library/gear/espresso/setup');
  await expect(page.getByRole('switch', { name: 'Bloom pause' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Bloom pause plus 1 s' })).toHaveCount(0);
  await page.getByRole('switch', { name: 'Bloom pause' }).click();
  await expect(page.getByRole('button', { name: 'Bloom pause plus 1 s' })).toBeVisible();
  await expectNoPageScroll();
  // Screen 43: a list feature switched on without an option asks for one before saving.
  await page.getByRole('switch', { name: 'Water', exact: true }).click();
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByText('Set Water first.')).toBeVisible();
  await screenshot('SetupFeatures');

  // No shot used it, so it can be deleted again, leaving the reference setup as it was.
  await page.goto('/library/gear/espresso');
  await page.getByRole('link', { name: /^Lelit Bianca/ }).click();
  await page.getByRole('button', { name: 'Edit Bloom pause' }).click();
  await page.getByRole('button', { name: 'Delete feature' }).click();
  await page.getByRole('button', { name: 'Edit Water' }).click();
  await page.getByRole('button', { name: 'Delete feature' }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('link', { name: /^Lelit Bianca/ })).not.toContainText('Bloom');
  await expect(page.getByRole('link', { name: /^Lelit Bianca/ })).not.toContainText('Water');
});

test('a new bean’s first shot starts from the edited My setup', async () => {
  await page.goto('/library/gear/espresso/setup');
  await page.getByRole('button', { name: 'Dose minus 0.1 gram' }).click();
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByRole('region', { name: 'My setup' })).toContainText(/Dose\s*17\.9\s*g/);

  await page.goto('/library/beans/new');
  await page.getByLabel('Name').fill('Kenya Kiambu');
  const today = await page.evaluate(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  });
  await page.locator('input[name=roastDate]').fill(today);
  await page.getByRole('button', { name: 'Add bean' }).click();
  await expect(page.getByRole('heading', { name: 'Kenya Kiambu', level: 1 })).toBeVisible();

  await page.goto('/shot/new');
  await page
    .getByRole('button', { name: /choose another bean/ })
    .click({ position: { x: 22, y: 10 } });
  await page
    .getByRole('region', { name: 'Choose a bean' })
    .getByRole('button', { name: /Kenya Kiambu/ })
    .click();
  await expect(
    page.getByRole('button', { name: /^Kenya Kiambu, choose another bean$/ })
  ).toBeVisible();
  await expect(page.getByRole('button', { name: /^Dose, 17\.9 g,/ })).toBeVisible();

  await page.goto('/library/gear/espresso/setup');
  await page.getByRole('button', { name: 'Dose plus 0.1 gram' }).click();
  await page.getByRole('button', { name: 'Save setup' }).click();
  await expect(page.getByRole('region', { name: 'My setup' })).toContainText(/Dose\s*18\.0\s*g/);
});
