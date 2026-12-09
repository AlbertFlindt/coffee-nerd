import Database from 'better-sqlite3';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { seededDatabase } from './installations';
import { openPage } from './clock';

// The shot form on the reference seed: Lelit Bianca, Timemore 064S, VST · 18 g, Daily
// routine, one open bean. The steps run in order and build on each other's shots. Each state is
// saved to screenshots/.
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

/** Sheets slide in and out; measure once they are in place. */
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

const card = (label: string): Locator =>
  page.getByRole('region', { name: 'Core values' }).locator('.cn-value-card', { hasText: label });

async function typeValue(label: string, value: string) {
  await page.getByRole('button', { name: new RegExp(`^${label}, .*tap to type$`) }).click();
  await page.getByRole('textbox', { name: label }).fill(value);
  await page.getByRole('textbox', { name: label }).press('Enter');
}

async function setSlider(name: string, value: number, min: number, max: number) {
  const slider = page.getByRole('slider', { name });
  // A sheet may still be sliding in, or need scrolling to the slider.
  await slider.scrollIntoViewIfNeeded();
  await settled();
  const box = (await slider.boundingBox())!;
  await page.mouse.click(box.x + ((value - min) / (max - min)) * box.width, box.y + box.height / 2);
}

const recipeTag = () => page.locator('.cn-tag');
const grind = () => page.getByRole('button', { name: /^Grind, .*tap to type$/ }).innerText();
const save = async () => {
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('status')).toContainText('Shot saved');
};

test('a bean’s first shot starts from My setup, with an empty time', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();

  await expect(page.getByRole('heading', { name: 'New shot' })).toBeVisible();
  await expect(page.getByText('Guji Hambela · Natural')).toBeVisible();
  await expect(page.getByText('Lelit Bianca · Timemore 064S')).toBeVisible();
  // Switched-on phases, then the temperature.
  await expect(page.getByText('Preinfusion 4 s · Low bar start 5 s · 93 °C')).toBeVisible();
  await expect(recipeTag()).toHaveText('New recipe');
  await expect(card('Grind')).toContainText('1.6');
  await expect(card('Dose')).toContainText('18.0 g');
  await expect(card('Yield')).toContainText('36.0 g');
  await expect(card('Time')).toContainText('— s');
  await expect(page.getByText('No earlier score')).toBeVisible();
  // Taste starts empty. Balance is in the Tasting sheet, not on the form.
  await expect(page.getByRole('slider', { name: 'Balance, sour to bitter' })).toHaveCount(0);
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  // Setup and Tasting sit side by side where More was.
  const setupBox = (await page.getByRole('button', { name: 'Setup', exact: true }).boundingBox())!;
  const tastingBox = (await page
    .getByRole('button', { name: 'Tasting', exact: true })
    .boundingBox())!;
  expect(Math.abs(setupBox.y - tastingBox.y)).toBeLessThanOrEqual(1);
  expect(setupBox.x + setupBox.width).toBeLessThan(tastingBox.x);
  await expect(page.getByRole('button', { name: 'More', exact: true })).toHaveCount(0);
  await expectNoPageScroll();
});

test('the first shot is saved with an empty time; tap a score', async () => {
  // Scores run from 0, undrinkable, to 10, divine; the chosen one reads as words by the title.
  const scores = page.getByRole('radiogroup', { name: 'Overall score 0 to 10' });
  await expect(scores.getByRole('radio')).toHaveText([
    '0',
    '1',
    '2',
    '3',
    '4',
    '5',
    '6',
    '7',
    '8',
    '9',
    '10'
  ]);
  await scores.getByRole('radio', { name: '0', exact: true }).click();
  await expect(page.getByText('Undrinkable', { exact: true })).toBeVisible();
  await page.getByRole('radio', { name: '8' }).click();
  await expect(page.getByRole('radio', { name: '8' })).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByText('Very good', { exact: true })).toBeVisible();
  await save();
});

test('the next shot copies the last one; its recipe is reused', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(recipeTag()).toHaveText('Recipe reused 1x');
  await expect(page.getByText('Last with this recipe: 8')).toBeVisible();
  // + on an empty time counts from 0; then the time is typed.
  await card('Time').getByRole('button', { name: 'Time plus 1 second' }).click();
  await expect(card('Time')).toContainText('1.0 s');
  await typeValue('Time', '28');
  await expect(card('Time')).toContainText('28.0 s');
  // Tapping the chosen score again clears it, so the shot stays not rated.
  await page.getByRole('radio', { name: '7' }).click();
  await page.getByRole('radio', { name: '7' }).click();
  await expect(page.getByRole('radio', { checked: true })).toHaveCount(0);
  await save();
});

test('Main: a reused recipe with its earlier score', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(recipeTag()).toHaveText('Recipe reused 2x');
  await expect(page.getByText('Last with this recipe: 8')).toBeVisible();
  await expect(page.getByRole('radio', { name: '8, last score with this recipe' })).toBeVisible();
  await expect(page.getByText('Ratio 1 : 2.0')).toBeVisible();
  await expect(page.locator('.cn-delta')).toHaveCount(0);
  await expectNoPageScroll();
  await screenshot('Main');
});

test('RecipeChanged: a finer grind is a new recipe, named, with deltas', async () => {
  await card('Grind').getByRole('button', { name: 'Grind minus 0.1' }).click();
  await typeValue('Time', '31');

  await expect(recipeTag()).toHaveText('New recipe · grind changed');
  await expect(card('Grind')).toContainText('1.5');
  await expect(card('Grind').locator('.cn-delta')).toHaveText('−0.1');
  await expect(card('Time').locator('.cn-delta')).toHaveText('+3.0');
  await expect(page.getByText('No earlier score')).toBeVisible();
  await expectNoPageScroll();
  await screenshot('RecipeChanged');
  await save();
});

test('RecipeReused: going back to the first grind says "Recipe reused"', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(card('Grind')).toContainText('1.5');
  await expect(recipeTag()).toHaveText('Recipe reused 1x');

  await card('Grind').getByRole('button', { name: 'Grind plus 0.1' }).click();
  await expect(recipeTag()).toHaveText('Recipe reused 2x');
  await expect(page.getByText('Last with this recipe: 8')).toBeVisible();
  await typeValue('Time', '28');
  await save();
});

test('Rated: changed results and a score; 0.1 g more is the same recipe', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(recipeTag()).toHaveText('Recipe reused 3x');
  // A dose within 0.2 g keeps the recipe; 0.3 g away is a new one.
  const dosePlus = card('Dose').getByRole('button', { name: 'Dose plus 0.1 gram' });
  const doseMinus = card('Dose').getByRole('button', { name: 'Dose minus 0.1 gram' });
  await dosePlus.click();
  await expect(recipeTag()).toHaveText('Recipe reused 3x');
  await dosePlus.click();
  await dosePlus.click();
  await expect(recipeTag()).toHaveText('New recipe · dose changed');
  for (let i = 0; i < 3; i++) await doseMinus.click();
  await expect(recipeTag()).toHaveText('Recipe reused 3x');
  await typeValue('Yield', '38.5');
  await typeValue('Time', '25.5');
  await page.getByRole('radio', { name: '7' }).click();

  await expect(card('Yield').locator('.cn-delta')).toHaveText('+2.5');
  await expect(card('Time').locator('.cn-delta')).toHaveText('−2.5');
  await expect(card('Grind').locator('.cn-delta')).toHaveCount(0);
  await expect(page.getByText('Ratio 1 : 2.1')).toBeVisible();
  await expectNoPageScroll();
  await screenshot('Rated');
});

test('MoreSetup: the Setup sheet; a changed value turns sage', async () => {
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Setup', exact: true });
  // The sheet has no tabs.
  await expect(sheet.getByRole('tab')).toHaveCount(0);
  await expect(sheet.getByText('Pressure profile')).toBeVisible();
  await expect(sheet.getByRole('switch', { name: 'Low bar end' })).toHaveAttribute(
    'aria-checked',
    'false'
  );
  await expect(sheet.getByText('Daily routine')).toBeVisible();
  // Save stays visible and usable under the sheet.
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
  await expectNoPageScroll();
  // At the reference size the whole Setup sheet fits inside the sheet, down to brew prep.
  const prep = (await sheet.getByRole('button', { name: /Brew prep/ }).boundingBox())!;
  const sheetBox = (await sheet.boundingBox())!;
  expect(prep.y + prep.height).toBeLessThanOrEqual(sheetBox.y + sheetBox.height);
  await screenshot('MoreSetup');

  await sheet.getByRole('button', { name: 'Temperature plus 1 °C' }).click();
  await expect(sheet.locator('.cn-delta', { hasText: '+1' })).toBeVisible();
  await expect(recipeTag()).toHaveText('New recipe · temperature changed');
  await sheet.getByRole('button', { name: 'Temperature minus 1 °C' }).click();
  await expect(recipeTag()).toHaveText('Recipe reused 3x');

  await sheet.getByRole('switch', { name: 'Low bar end' }).click();
  await expect(sheet.locator('.cn-delta', { hasText: 'On' })).toBeVisible();
  await sheet.getByRole('switch', { name: 'Low bar end' }).click();
  await page.getByRole('button', { name: 'Close Setup' }).click({ position: { x: 200, y: 40 } });
  await expect(sheet).toBeHidden();
});

test('MoreTasting: the Tasting sheet, balance first', async () => {
  await page.getByRole('button', { name: 'Tasting', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Tasting', exact: true });
  await expect(sheet.getByRole('slider').first()).toHaveAccessibleName('Balance, sour to bitter');
  // Every slider has balance's centre mark and a middle word.
  await expect(sheet.locator('.middle')).toHaveCount(4);
  await expect(sheet.locator('.ends')).toHaveText([
    'SourBalancedBitter',
    'LightMediumHeavy',
    'LowMediumHigh',
    'ShortMediumLong'
  ]);
  await expect(sheet.getByRole('slider', { name: 'Aftertaste, short to long' })).toHaveAttribute(
    'aria-valuetext',
    'Not set'
  );
  // The balance in words.
  await setSlider('Balance, sour to bitter', -3, -10, 10);
  await expect(sheet.getByRole('slider', { name: 'Balance, sour to bitter' })).toHaveAttribute(
    'aria-valuetext',
    'Slightly sour'
  );
  await setSlider('Body, light to heavy', 6, 0, 10);
  await setSlider('Sweetness, low to high', 8, 0, 10);
  await expect(sheet.getByRole('slider', { name: 'Body, light to heavy' })).toHaveAttribute(
    'aria-valuetext',
    'Medium-heavy'
  );
  await sheet.getByRole('button', { name: 'Berry' }).click();
  await sheet.getByRole('button', { name: 'Dark chocolate' }).click();
  await expect(sheet.getByRole('button', { name: 'Berry' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  // Notes are on the form, not in the Tasting sheet.
  await expect(sheet.getByRole('textbox', { name: 'Notes' })).toHaveCount(0);
  await expectNoPageScroll();
  await screenshot('MoreTasting');

  await sheet.getByRole('button', { name: 'Add your own' }).click();
  await sheet.getByRole('textbox', { name: 'New flavor note' }).fill('Blood orange');
  await sheet.getByRole('textbox', { name: 'New flavor note' }).press('Enter');
  await expect(sheet.getByRole('button', { name: 'Blood orange' })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  // A set slider can be cleared.
  await sheet.getByRole('button', { name: 'Clear sweetness' }).click();
  await expect(sheet.getByRole('slider', { name: 'Sweetness, low to high' })).toHaveAttribute(
    'aria-valuetext',
    'Not set'
  );

  // Tapping the dimmed form closes the sheet.
  await page.getByRole('button', { name: 'Close Tasting' }).click({ position: { x: 200, y: 40 } });
  await expect(sheet).toBeHidden();
  // Notes belong to the shot: typed on the form, saved with it.
  const notes = page.getByRole('textbox', { name: 'Notes' });
  await expect(notes).toHaveAccessibleDescription('Just for you, not used in Insights');
  await notes.fill('Ran a little fast');
  await expectNoPageScroll();
  await save();

  const db = new Database(DATABASE, { readonly: true });
  const saved = db
    .prepare(
      `select s.score, s.balance, s.body, s.sweetness, s.yield, s.time, s.notes,
         (select group_concat(t.name, ',') from shot_tag st join tag t on t.id = st.tag_id
          where st.shot_id = s.id) as tags
       from shot s order by s.brewed_at desc limit 1`
    )
    .get();
  db.close();
  expect(saved).toEqual({
    score: 7,
    balance: -3,
    body: 6,
    sweetness: null,
    yield: 38500,
    time: 25500,
    notes: 'Ran a little fast',
    tags: expect.stringMatching(/^(?=.*Berry)(?=.*Dark chocolate)(?=.*Blood orange)/)
  });
});

test('BrewNext: a recipe marked Brew next is where "+" starts, until cleared', async () => {
  // The mark is set with the recipe's button on the bean detail page.
  await page.goto('/library/beans');
  await page.getByRole('main').locator('.row:not(.finished)', { hasText: 'Guji Hambela' }).click();
  const row = page
    .locator('.recipe')
    .filter({ has: page.getByRole('button', { name: /^Grind 1\.5 / }) });
  await row.getByRole('button', { name: 'Brew this recipe next' }).click();
  await expect(row.getByRole('button', { name: 'Brewing next. Tap to undo' })).toBeVisible();
  await expect(row).toContainText('Next shot starts here');

  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(page.getByText('Recipe chosen from Library')).toBeVisible();
  await expect(card('Grind')).toContainText('1.5');
  await expect(recipeTag()).toHaveText('Recipe reused 1x');
  await expectNoPageScroll();
  await screenshot('BrewNext');

  await page.getByRole('button', { name: 'Use last shot recipe' }).click();
  await expect(page.getByText('Recipe chosen from Library')).toBeHidden();
  await expect(card('Grind')).toContainText('1.6');
});

test('the bean card lists the open beans', async () => {
  await page
    .getByRole('button', { name: /choose another bean/ })
    .click({ position: { x: 22, y: 10 } });
  const sheet = page.getByRole('region', { name: 'Choose a bean' });
  await expect(sheet.getByRole('button', { name: /Guji Hambela/ })).toHaveAttribute(
    'aria-pressed',
    'true'
  );
  // Each bean with its roaster, so bags with the same name tell apart.
  const tile = sheet.getByRole('button', { name: /Guji Hambela/ });
  for (const text of ['Guji Hambela', 'Nordlys Roasters', 'Natural', 'since roast'])
    await expect(tile).toContainText(text);
  await page
    .getByRole('button', { name: 'Close bean list' })
    .click({ position: { x: 200, y: 40 } });
  await expect(sheet).toBeHidden();
});

test('a shot that uses up the bag finishes the bean, with Undo', async () => {
  const db = new Database(DATABASE);
  const used = db
    .prepare('select sum(r.dose) as d from shot s join recipe r on r.id = s.recipe_id')
    .get() as {
    d: number;
  };
  db.prepare('update bean set bag_weight = ?').run(used.d + 18000);
  db.close();

  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Guji Hambela is finished: its bag is used up.'
  );
  // With Undo the bar stays 10 seconds, past the 4 of "Shot saved".
  await page.waitForTimeout(5000);
  await expect(page.getByRole('button', { name: 'Undo' })).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status')).toContainText('Guji Hambela is open again');
  // "… is open again" fades like "Shot saved".
  await expect(page.getByRole('status')).toHaveText('', { timeout: 6000 });
  await page.getByRole('link', { name: 'New shot' }).click();
  await expect(page.getByText('Guji Hambela · Natural')).toBeVisible();
});

// The form adapts to a phone whose browser leaves less height than the reference, e.g. a Pixel 8a
// in Chrome with its address bar (about 412 × 780), and the Tasting sheet still fits above Save.
test.describe('a shorter screen', () => {
  for (const height of [780, 700]) {
    test(`at 412 × ${height} nothing overlaps Save and the sheet fits`, async () => {
      await page.setViewportSize({ width: 412, height });
      await page.goto('/shot/new');
      const save = page.getByRole('button', { name: 'Save shot' });
      await expect(save).toBeVisible();
      await expectNoPageScroll();
      // Save is not covered by anything above it, and the form ends above the Save area.
      const covered = await save.evaluate((el) => {
        const box = el.getBoundingClientRect();
        const top = document.elementFromPoint(box.left + box.width / 2, box.top + 4);
        return top !== el && !el.contains(top);
      });
      expect(covered).toBe(false);
      await screenshot(`Main-${height}`);
      const formBottom = await page.locator('main').evaluate((el) => {
        const last = el.lastElementChild!.getBoundingClientRect();
        return last.bottom <= el.getBoundingClientRect().bottom + 0.5;
      });
      // At 780 the whole form fits; on a smaller screen it may scroll inside its own area instead.
      if (height >= 780) expect(formBottom).toBe(true);

      await page.getByRole('button', { name: 'Tasting', exact: true }).click();
      const sheet = page.getByRole('region', { name: 'Tasting', exact: true });
      // The sheet scrolls as a whole, so the flavor chips can be reached.
      await sheet.getByRole('button', { name: 'Berry' }).scrollIntoViewIfNeeded();
      await expect(sheet.getByRole('button', { name: 'Berry' })).toBeInViewport();
      await screenshot(`MoreTasting-${height}`);
      const sheetBottom = (await sheet.boundingBox())!;
      const saveBox = (await save.boundingBox())!;
      expect(sheetBottom.y + sheetBottom.height).toBeLessThanOrEqual(saveBox.y);
      await page
        .getByRole('button', { name: 'Close Tasting' })
        .click({ position: { x: 200, y: 20 } });
      await expect(sheet).toBeHidden();
    });
  }
});

test('empty sliders show a handle, buttons flash when pressed, the sheet drags closed', async () => {
  await page.setViewportSize({ width: 412, height: 915 });
  await page.goto('/shot/new');

  // An empty slider shows a hollow dashed handle in the middle.
  await page.getByRole('button', { name: 'Tasting', exact: true }).click();
  const balance = page.getByRole('slider', { name: 'Balance, sour to bitter' });
  await expect(balance.locator('.cn-slider-handle--empty')).toHaveCSS('border-top-style', 'dashed');
  await page.getByRole('button', { name: 'Close Tasting' }).click({ position: { x: 200, y: 20 } });
  await expect(balance).toBeHidden();

  // A −/+ button turns amber while it is held down.
  const plus = page.getByRole('button', { name: 'Dose plus 0.1 gram' });
  const box = (await plus.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await expect(plus).toHaveCSS('background-color', 'rgb(231, 169, 85)');
  await page.mouse.up();
  await expect(plus).not.toHaveCSS('background-color', 'rgb(231, 169, 85)');

  // A short drag on the handle springs back; a longer one closes the sheet.
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Setup', exact: true });
  await expect(sheet).toBeVisible();
  await settled();
  // Measure once the sheet has stopped moving: its top is the same in two frames in a row.
  await expect
    .poll(async () => {
      const before = (await sheet.boundingBox())!.y;
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
      return (await sheet.boundingBox())!.y === before;
    })
    .toBe(true);
  const grip = (await sheet.locator('.cn-sheet__grip').boundingBox())!;
  // The whole 44 px strip from the sheet's top edge can be dragged; the handle sits in its middle.
  const sheetBox = (await sheet.boundingBox())!;
  const handle = (await sheet.locator('.cn-sheet__handle').boundingBox())!;
  // Chromium lays out in 1/64 px; a fractional position can read 44 px as 43.99999.
  const layoutPx = (n: number) => Math.round(n * 64) / 64;
  expect(layoutPx(grip.height)).toBeGreaterThanOrEqual(44);
  expect(Math.abs(grip.y - sheetBox.y)).toBeLessThanOrEqual(1);
  expect(Math.abs(handle.y + handle.height / 2 - (grip.y + grip.height / 2))).toBeLessThanOrEqual(
    1
  );
  const drag = async (distance: number) => {
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 10);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + 10 + distance, { steps: 5 });
    await page.mouse.up();
  };
  await drag(30);
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveCSS('transform', 'none');
  await drag(200);
  await expect(sheet).toBeHidden();

  // An amber button presses in while held.
  const save = page.getByRole('button', { name: 'Save shot' });
  const saveBox = (await save.boundingBox())!;
  await page.mouse.move(saveBox.x + saveBox.width / 2, saveBox.y + saveBox.height / 2);
  await page.mouse.down();
  await expect(save).not.toHaveCSS('transform', 'none');
  await page.mouse.move(0, 0);
  await page.mouse.up();
});

test('the sheet slides; with reduced motion it just appears; saving with it open leaves one page', async () => {
  await page.goto('/shot/new');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  expect(
    await page.evaluate(() => document.querySelector('section.sheet')!.getAnimations().length)
  ).toBeGreaterThan(0);
  await expect(page.getByRole('region', { name: 'Setup', exact: true })).toBeVisible();

  // Save works with the sheet open, and the form leaves at once (no sheet sliding out over Home).
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('status')).toContainText('Shot saved');
  await expect(page.getByRole('heading', { name: 'New shot' })).toHaveCount(0);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/shot/new');
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Setup', exact: true })).toBeVisible();
  const sheetMotion = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('.layer, .layer > *')].flatMap((el) => el.getAnimations())
          .length
    );
  expect(await sheetMotion()).toBe(0);
  await page.getByRole('button', { name: 'Close Setup' }).click({ position: { x: 200, y: 20 } });
  await expect(page.getByRole('region', { name: 'Setup', exact: true })).toBeHidden();
  await page.emulateMedia({ reducedMotion: null });
});

/** A one-finger swipe made of real touch events, as on the phone. */
async function swipe(from: { x: number; y: number }, dx: number, dy: number) {
  const touch = await page.context().newCDPSession(page);
  const at = (i: number) => [{ x: from.x + (dx * i) / 8, y: from.y + (dy * i) / 8 }];
  await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= 8; i++) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
  }
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
}

test("the phone's back gesture closes the sheet, not the shot", async () => {
  await page.goto('/');
  await page.getByRole('link', { name: 'New shot' }).click();
  await page.getByRole('button', { name: 'Grind plus 0.1' }).click();
  const entered = await grind();
  const sheet = page.getByRole('region', { name: 'Setup', exact: true });

  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await expect(sheet).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
  expect(await grind()).toBe(entered);

  // From a list inside the sheet, back returns to Setup first.
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await sheet.getByRole('button', { name: /^Basket/ }).click();
  await expect(sheet.getByRole('button', { name: 'Back to Setup' })).toBeVisible();
  await page.goBack();
  await expect(sheet.getByText('Pressure profile')).toBeVisible();
  await page.goBack();
  await expect(sheet).toBeHidden();

  // Closed another way, the sheet leaves nothing behind: the next back leaves the form.
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await sheet.getByRole('button', { name: /^Basket/ }).click();
  await page.getByRole('button', { name: 'Close Setup' }).click({ position: { x: 200, y: 20 } });
  await expect(sheet).toBeHidden();
  await settled();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();

  // Reloaded with the sheet open: one back leaves the form.
  await page.getByRole('link', { name: 'New shot' }).click();
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await expect(sheet).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();

  // Left with the sheet open (as Save does): back from Home opens the form once, not twice.
  await page.getByRole('link', { name: 'New shot' }).click();
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  await expect(sheet).toBeVisible();
  await page.getByRole('link', { name: 'Back without saving' }).dispatchEvent('click');
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeVisible();
  await expect(sheet).toBeHidden();
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
});

test('swiping the sheet down closes it, but not on a slider', async () => {
  await page.goto('/shot/new');
  const entered = await grind();
  await page.getByRole('button', { name: 'Tasting', exact: true }).click();
  const tasting = page.getByRole('region', { name: 'Tasting', exact: true });
  await expect(tasting).toBeVisible();
  await settled();
  // Across a slider the finger sets the slider; the sheet stays.
  const slider = (await tasting
    .getByRole('slider', { name: 'Body, light to heavy' })
    .boundingBox())!;
  await swipe({ x: slider.x + 20, y: slider.y + slider.height / 2 }, 120, 30);
  await expect(tasting).toBeVisible();
  await expect(tasting).toHaveCSS('transform', 'none');
  await page.getByRole('button', { name: 'Close Tasting' }).click({ position: { x: 200, y: 20 } });

  // Down from a −/+ row: the sheet goes, and the row's value stays as it was.
  await page.getByRole('button', { name: 'Setup', exact: true }).click();
  const setup = page.getByRole('region', { name: 'Setup', exact: true });
  await settled();
  const minus = setup.getByRole('button', { name: 'Temperature minus 1 °C' });
  const box = (await minus.boundingBox())!;
  // A short swipe springs back.
  await swipe({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, 0, 40);
  await expect(setup).toBeVisible();
  await expect(setup).toHaveCSS('transform', 'none');
  await swipe({ x: box.x + box.width / 2, y: box.y + box.height / 2 }, 0, 200);
  await expect(setup).toBeHidden();
  await expect(recipeTag()).toHaveText(/^Recipe reused/);
  expect(await grind()).toBe(entered);
  // Its history entry went with it.
  await settled();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Save shot' })).toBeHidden();
});

test('Flavor notes folds away, and stays folded on this phone', async () => {
  await page.goto('/shot/new');
  await page.getByRole('button', { name: 'Tasting', exact: true }).click();
  const sheet = page.getByRole('region', { name: 'Tasting', exact: true });
  const fold = sheet.getByRole('button', { name: /^Flavor notes/ });
  await expect(fold).toHaveAttribute('aria-expanded', 'true');
  await fold.click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(sheet.getByRole('button', { name: 'Berry' })).toBeHidden();
  await expect(sheet.getByRole('button', { name: 'Add your own' })).toBeHidden();
  await screenshot('TastingFolded');

  // Remembered for the next shot.
  await page.reload();
  await page.getByRole('button', { name: 'Tasting', exact: true }).click();
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await fold.click();
  await expect(sheet.getByRole('button', { name: 'Berry' })).toBeVisible();
  await page.getByRole('button', { name: 'Close Tasting' }).click({ position: { x: 200, y: 20 } });
});
