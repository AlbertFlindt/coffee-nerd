import Database from 'better-sqlite3';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { fixClock } from './clock';
import { seededDatabase } from './installations';

// Motion and feel on the reference seed: screens cross-fade (View Transitions) with the tab bar in
// place, a −/+ rolls its number in and buzzes, Home's graph chips fade where more chips wait, and a
// Beans line that wraps starts without a dot. With reduced motion the screens just change.
test.describe.configure({ mode: 'serial' });

let page: Page;

/** Counts cross-fades and buzzes, so a test can tell they happened. */
async function open(browser: Browser, reducedMotion: 'reduce' | 'no-preference'): Promise<Page> {
  const context = await browser.newContext({ reducedMotion });
  await fixClock(context);
  await context.addInitScript(() => {
    const w = window as unknown as { fades: number; buzzes: number[] };
    w.fades = 0;
    w.buzzes = [];
    const start = document.startViewTransition?.bind(document);
    if (start)
      document.startViewTransition = ((update: () => Promise<void>) => {
        w.fades++;
        return start(update);
      }) as typeof document.startViewTransition;
    navigator.vibrate = (ms: VibratePattern) => {
      w.buzzes.push(Number(ms));
      return true;
    };
  });
  const p = await context.newPage();
  await p.goto('/login');
  await p.getByLabel('Name').fill('Demo');
  await p.getByLabel('Password', { exact: true }).fill('coffee-nerd');
  await p.getByRole('button', { name: 'Sign in' }).click();
  await expect(p.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  return p;
}

const settled = (p: Page) =>
  p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
const count = (p: Page, what: 'fades' | 'buzzes') =>
  p.evaluate((w) => {
    const v = (window as unknown as Record<string, number | number[]>)[w];
    return Array.isArray(v) ? v.length : v;
  }, what);

test.beforeAll(async ({ browser }) => {
  page = await open(browser, 'no-preference');
});

test.afterAll(() => page.close());

test('a tab cross-fades into the next while the tab bar stays', async () => {
  const before = await count(page, 'fades');
  const bar = page.getByRole('navigation', { name: 'Main' });
  const at = await bar.boundingBox();
  await bar.getByRole('link', { name: 'Journal' }).click();
  await expect(page).toHaveURL(/\/journal/);
  expect(await count(page, 'fades')).toBe(before + 1);
  await settled(page);
  expect(await bar.boundingBox()).toEqual(at);
  await bar.getByRole('link', { name: 'Home' }).click();
  await expect(page.getByRole('heading', { name: 'Coffee Nerd' })).toBeVisible();
  expect(await count(page, 'fades')).toBe(before + 2);
});

test('Home fades the side of the graph chips that has more chips', async () => {
  const chips = page.getByRole('tablist', { name: 'Graph' });
  await expect(chips).toHaveAttribute('data-more-after');
  await expect(chips).not.toHaveAttribute('data-more-before');
  await chips.evaluate((el) => el.scrollTo({ left: el.scrollWidth }));
  await expect(chips).toHaveAttribute('data-more-before');
  await expect(chips).not.toHaveAttribute('data-more-after');
});

test('a −/+ rolls in one number and buzzes once per tap', async () => {
  await page.goto('/shot/new');
  const dose = page
    .getByRole('region', { name: 'Core values' })
    .locator('.cn-value-card', { hasText: 'Dose' });
  const before = await count(page, 'buzzes');
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: /^Dose plus/ }).click();
  await settled(page);
  await expect(dose.locator('.number')).toHaveCount(1);
  await expect(dose.getByRole('button', { name: /^Dose, 18\.3 g/ })).toBeVisible();
  expect(await count(page, 'buzzes')).toBe(before + 3);
});

test('a line of bean numbers that wraps starts without a dot', async () => {
  // A bag weight adds "250 g left", a third number, so the line has two dots to wrap between.
  const db = new Database(seededDatabase(import.meta.url));
  db.prepare('update bean set bag_weight = 250000').run();
  db.close();
  await page.goto('/library/beans');
  // On the seed every line fits; narrow them so the numbers wrap.
  await page
    .locator('.numbers')
    .evaluateAll((all) => all.forEach((el) => ((el as HTMLElement).style.width = '160px')));
  const lines = await page.locator('.numbers').evaluateAll((all) =>
    all.flatMap((numbers) => {
      const box = numbers.getBoundingClientRect();
      return [...numbers.querySelectorAll('.dot')].map((dot) => {
        const item = dot.parentElement!.getBoundingClientRect();
        return {
          startsLine: Math.abs(item.left - box.left) < 1,
          shown:
            dot.getBoundingClientRect().right <= box.right &&
            dot.getBoundingClientRect().left >= box.left
        };
      });
    })
  );
  expect(lines.some((dot) => dot.startsLine)).toBe(true);
  expect(lines.some((dot) => !dot.startsLine)).toBe(true);
  for (const dot of lines) expect(dot.shown).toBe(!dot.startsLine);
});

test('the roast-age block is as tall on a card without an origin line', async () => {
  await page.goto('/library/beans');
  // A copy of the first card without its origin line stands in for a bean without one.
  const heights = await page.evaluate(() => {
    const card = document.querySelector('a.row')!;
    const bare = card.cloneNode(true) as HTMLElement;
    bare.querySelector('.line')?.remove();
    card.before(bare);
    return [...document.querySelectorAll('.age')].map((a) => a.getBoundingClientRect().height);
  });
  expect(new Set(heights).size).toBe(1);
});

test('with reduced motion the screens change without a cross-fade', async ({ browser }) => {
  const still = await open(browser, 'reduce');
  const bar = still.getByRole('navigation', { name: 'Main' });
  await bar.getByRole('link', { name: 'Journal' }).click();
  await expect(still).toHaveURL(/\/journal/);
  expect(await count(still, 'fades')).toBe(0);
  await still.close();
});
