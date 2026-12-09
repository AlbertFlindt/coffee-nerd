import { expect, test, type Page } from '@playwright/test';
import { openPage } from './clock';

// Insights (screens 23–25) on the seeded shot history (npm run db:seed -- --history): 214
// shots on 9 beans. The designed screens are saved to screenshots/ for comparing. The last tests save
// and rate a shot, so they run after the screenshots.
test.describe.configure({ mode: 'serial' });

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

const card = (title: string | RegExp) =>
  page.getByRole('article').filter({ has: page.getByRole('heading', { name: title }) });

test('Insights: the tab bar opens it on What I like with the data basis', async () => {
  const external: string[] = [];
  page.on('request', (r) => {
    if (new URL(r.url()).host !== 'localhost:4175') external.push(r.url());
  });
  const bar = page.getByRole('navigation', { name: 'Main' });
  await bar.getByRole('link', { name: 'Insights' }).click();
  await expect(page.getByRole('heading', { name: 'Insights', level: 1 })).toBeVisible();
  await expect(bar.getByRole('link', { name: 'Insights' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('From 214 shots · 9 beans')).toBeVisible();
  const topics = page.getByRole('tablist', { name: 'Insight topics' });
  await expect(topics.getByRole('tab')).toHaveText([
    'What I like',
    'Progress',
    'Dial-in',
    'Comparisons',
    'Numbers'
  ]);
  await expect(topics.getByRole('tab', { name: 'What I like' })).toHaveAttribute(
    'aria-selected',
    'true'
  );

  // Score by process as a box plot, score by origin as average ± 1 σ, each with its basis.
  await expect(card('Naturals are your thing')).toContainText(
    'Score by bean process · box = middle 50% · amber line = median · whiskers = full range'
  );
  await expect(card('Naturals are your thing').getByRole('img')).toHaveAttribute(
    'aria-label',
    /^Box plot of score\. Natural: median 8, .*38 shots; Honey: .*12 shots; Washed: .*36 shots$/
  );
  await expect(card('Ethiopia leads your origins')).toContainText(
    'Average score ± 1 standard deviation · 96 rated shots'
  );
  await expectNoPageScroll();
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: 'screenshots/Insights.png' });
  // Score by roaster, below the two designed cards, drawn like score by origin.
  const roasters = card('Nordlys Roasters leads your roasters');
  await expect(roasters).toContainText('Highest average: 7.6 against 7 for Kaffeværket.');
  await expect(roasters).toContainText('Average score ± 1 standard deviation · 96 rated shots');
  // No request leaves the server: the app is self-hosted and private.
  expect(external).toEqual([]);
});

test('tapping a row shows its exact numbers, tapping again hides them', async () => {
  const process = card('Naturals are your thing');
  const natural = process.getByRole('button', { name: /^Natural: median 8/ });
  await natural.click();
  await expect(natural).toHaveAttribute('aria-pressed', 'true');
  await expect(process.locator('.tip')).toHaveText(/^Natural: median 8, middle half .*, 38 shots$/);
  await natural.click();
  await expect(process.locator('.tip')).toHaveCount(0);

  const ethiopia = card('Ethiopia leads your origins').getByRole('button', { name: /^Ethiopia:/ });
  await ethiopia.click();
  await expect(card('Ethiopia leads your origins').locator('.tip')).toHaveText(
    /^Ethiopia: average \d(\.\d)?, standard deviation \d(\.\d)?, 41 shots$/
  );
});

test('only the card list scrolls', async () => {
  const main = page.locator('main');
  const scrolls = await main.evaluate((el) => getComputedStyle(el).overflowY);
  expect(scrolls).toBe('auto');
  await expectNoPageScroll();
});

async function openTopic(name: string) {
  const tab = page.getByRole('tab', { name });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

test('InsightsProgress: Progress shows the weekly score, the last bag and dial-in speed', async () => {
  await openTopic('Progress');
  // The title and sentence follow the seeded history, which is drawn back from the time the test
  // runs: early in the week (a Monday) this week has fewer than 2 rated shots yet and is a gap, so
  // the span is 11 weeks, and the spread may then stay about the same.
  const weekly = card(/^(Better and steadier|Getting better)$/);
  // The sentence spans the first to the last drawn week.
  await expect(weekly).toContainText(
    /^.*Up \d(\.\d)? points in 1[12] weeks, and your spread (halved|narrowed|stayed about the same)/
  );
  await expect(weekly).toContainText('11 weeks ago');
  await expect(weekly).toContainText('This week');
  await expect(weekly).toContainText('Weekly average score · shaded band = ± 1 standard deviation');
  const week = weekly.getByRole('button', { name: /^Week of .*: average / }).last();
  await week.click();
  await expect(weekly.locator('.tip')).toHaveText(
    /^Week of \d+ \w{3}: average \d(\.\d)?, standard deviation \d(\.\d)?, \d+ shots$/
  );
  await week.click();

  // The last finished bag in numbers, and the shots each bag took to settle on its recipe.
  const bag = card('Huila, the whole bag');
  await expect(bag).toContainText(/\d+ shots over \d+ days; /);
  await expect(bag).toContainText(/^.*Your last finished bag · \d+ \w+ to \d+ \w+$/);
  for (const label of ['Shots', 'Coffee', 'Days', 'To dial in', 'Roast age', 'Shot time', 'Ratio'])
    await expect(bag.getByRole('term').filter({ hasText: new RegExp(`^${label}$`) })).toBeVisible();
  const speed = card(/dial in/);
  await expect(speed).toContainText('Shots before the recipe a bag was brewed most with');
  // The 6 latest bags with 3 shots or more, oldest first.
  const bags = speed.getByRole('button', { name: /^.+: \d+ shots? to dial in, of \d+ shots$/ });
  await expect(bags).toHaveCount(6);
  await bags.first().click();
  await expect(speed.locator('.tip')).toHaveText(/^.+: \d+ shots? to dial in, of \d+ shots$/);
  await expect(page.getByRole('article')).toHaveCount(3);
  await expectNoPageScroll();
  await page.screenshot({ path: 'screenshots/InsightsProgress.png' });
});

test('InsightsDialIn: Dial-in shows grind against time, the spread and shots out of line', async () => {
  await openTopic('Dial-in');
  const grind = card(/^About \d+(\.\d)? s per grind step$/);
  await expect(grind).toContainText(
    /On Guji Hambela, each 0\.1 (lower|higher) on the dial adds about \d+(\.\d)? s\./
  );
  await expect(
    grind.getByRole('img', { name: /^Shot time against grind, \d+ shots: / })
  ).toBeVisible();
  // Points overlap at one grind: a tap names every shot there, many as their range.
  await grind
    .getByRole('button', { name: /^Grind \d(\.\d)?: \d+\.\d s$/ })
    .last()
    .click();
  await expect(grind.locator('.tip')).toHaveText(
    /^Grind \d(\.\d)?(: \d+\.\d s|, [23] shots: \d+\.\d s(, \d+\.\d s)+|, \d+ shots: \d+\.\d to \d+\.\d s)$/
  );

  const bell = card(/^Your shot time (is under control|wanders)$/);
  await expect(bell).toContainText(
    /On Guji Hambela, 2 in 3 shots land within ± \d+\.\d s of their recipe’s average\./
  );
  await expect(bell).toContainText(
    /^.*Shot time against its recipe’s average · Guji Hambela · \d+ shots on \d+ recipes · σ \d\.\d s$/
  );
  await expect(bell.getByRole('img')).toHaveAttribute(
    'aria-label',
    /^Distribution of shot time against each recipe’s average: \d+ shots/
  );

  // A tap on a shot out of line opens it.
  const odd = card(/^(\d+ shots? ran out of line|No shot ran out of line)$/);
  await expect(odd).toContainText(/shots? checked/);
  await expectNoPageScroll();
  await page.screenshot({ path: 'screenshots/InsightsDialIn.png' });
  const shots = odd.getByRole('link');
  if ((await shots.count()) > 0) {
    await shots.first().click();
    await expect(page).toHaveURL(/\/journal\/[\w-]+$/);
    await page.goBack();
    await openTopic('Dial-in');
  }
});

test('InsightsCompare: Comparisons shows routines and the steadiest beans', async () => {
  await openTopic('Comparisons');
  const routines = card('Daily routine is more repeatable');
  await expect(routines).toContainText(
    'Same bean, same recipe: your shot time wanders less with the Daily routine.'
  );
  await expect(routines).toContainText(
    'Guji Hambela only · average shot time ± 1 standard deviation'
  );
  await expect(routines.getByRole('button', { name: /^Daily routine: average/ })).toBeVisible();
  const beans = card('Most consistent beans');
  await expect(beans).toContainText('Standard deviation of score · reused recipes only');
  await expect(beans.getByRole('button')).toHaveCount(4);
  await expect(beans.getByRole('button').first()).toHaveAccessibleName(
    /^Guji Hambela: standard deviation 0\.\d, 25 shots$/
  );
  // The seed brews every machine feature one way per bean: the card says what it needs.
  await expect(card('Machine features')).toContainText(
    'Rate 5 shots each with a machine feature on and off, on the same bean, to compare.'
  );
  await expectNoPageScroll();
  await page.screenshot({ path: 'screenshots/InsightsCompare.png' });
});

test('InsightsMore: flavor families, sour or bitter by ratio, grinders and baskets', async () => {
  await openTopic('What I like');
  const families = card('Fruity shots score highest');
  await expect(families).toContainText(
    /Shots with fruity notes average \d\.\d against \d\.\d for /
  );
  await expect(families.getByRole('button', { name: /^Fruity: average/ })).toBeVisible();
  await families.screenshot({ path: 'screenshots/InsightsFamilies.png' });

  await openTopic('Dial-in');
  const ratio = card(
    /^(Longer ratios taste more (bitter|sour)|Ratio barely moves sour or bitter)$/
  );
  await expect(ratio).toContainText(/On Guji Hambela, /);
  await expect(
    ratio.getByRole('img', { name: /^Balance against ratio, \d+ shots: / })
  ).toBeVisible();
  // The balance axis names its ends.
  await expect(ratio.locator('svg text', { hasText: 'Sour' })).toBeVisible();
  await expect(ratio.locator('svg text', { hasText: 'Bitter' })).toBeVisible();
  await ratio.screenshot({ path: 'screenshots/InsightsRatio.png' });

  await openTopic('Comparisons');
  const grinders = card(/leads your grinders$|^No clear favorite grinder$/);
  await expect(grinders.getByRole('button', { name: /^Comandante C40: average/ })).toBeVisible();
  const baskets = card(/leads your baskets$|^No clear favorite basket$/);
  await expect(baskets.getByRole('button', { name: /^IMS · 18 g: average/ })).toBeVisible();
  await grinders.screenshot({ path: 'screenshots/InsightsGrinders.png' });
});

test('InsightsNumbers: Numbers shows ratio, flow, when you brew and coffee per month', async () => {
  await openTopic('Numbers');
  const ratio = card(/^Your ratio is 1 : \d\.\d$/);
  await expect(ratio).toContainText(/2 in 3 shots land between 1 : \d\.\d and 1 : \d\.\d\./);
  await expect(ratio).toContainText(/Yield per gram of dose · \d+ shots · σ \d\.\d/);
  const flow = card(/^Your shots flow at \d\.\d g\/s$/);
  await flow.getByRole('button').first().click();
  await expect(flow.locator('.tip')).toHaveText(/^\d(\.\d+)? to \d(\.\d+)? g\/s: \d+ shots?$/);

  const hours = card(/^Your coffee hour is \d\d:00$/);
  await expect(hours).toContainText(
    /\d+% of your shots are brewed between \d\d:00 and \d\d:00; \w+day is your busiest day\./
  );
  await hours
    .getByRole('button', { name: /^Monday \d\d:00: / })
    .first()
    .click();
  await expect(hours.locator('.tip')).toHaveText(/^Monday \d\d:00: \d+ shots?$/);

  const month = card(/^\d+ g of coffee in 30 days$/);
  await expect(month).toContainText(/\d+ shots, about \d(\.\d)? a day\./);
  await expect(
    month.getByRole('button', { name: /so far$|: \d+ g in \d+ shots?$/ }).last()
  ).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(4);
  await page.screenshot({ path: 'screenshots/InsightsNumbers.png' });
});

test('HomeGraphs: on a long history, Home shows time vs. yield, roast age and consistency', async () => {
  await page.goto('/');
  const graphs = page.getByRole('region', { name: 'Graphs' });
  const chips = graphs.getByRole('tablist', { name: 'Graph' });
  await expect(chips.getByRole('tab', { name: 'Dial-in' })).toHaveAttribute(
    'aria-selected',
    'true'
  );

  // The last 30 shots with a time and a yield; tapping a point shows its numbers.
  await chips.getByRole('tab', { name: 'Time vs. yield' }).click();
  await expect(graphs).toContainText('Yield against time · last 30 shots');
  await expect(
    graphs.getByRole('img', { name: /^Yield against time for the last 30 shots, oldest first: / })
  ).toBeVisible();
  await expect(graphs).toContainText('Score 8 or more');
  await graphs
    .getByRole('button', { name: /^\d+\.\d s, \d+\.\d g, / })
    .last()
    .click();
  await expect(graphs.getByText(/^\d+\.\d s · \d+\.\d g/)).toBeVisible();
  await expectNoPageScroll();
  await page.screenshot({ path: 'screenshots/HomeTimeYield.png' });

  // Average score ± 1 σ per week since roast, every bag of the bean together.
  await chips.getByRole('tab', { name: 'Roast age' }).click();
  await expect(graphs).toContainText('Average score by days since roast');
  const ranges = graphs.getByRole('button', { name: /^(\d+–\d+|28\+) days: average / });
  expect(await ranges.count()).toBeGreaterThanOrEqual(2);
  await expectNoPageScroll();
  await page.screenshot({ path: 'screenshots/HomeRoastAge.png' });

  // Shot time ± 1 σ of the recipes brewed 3 times or more, at most 4.
  await chips.getByRole('tab', { name: 'Consistency' }).click();
  await expect(graphs).toContainText('Shot time per recipe brewed 3 times or more');
  const recipes = graphs.getByRole('button', { name: /^\d\.\d · \d+\.\d g( \(\d\))?: average / });
  await expect(recipes).toHaveCount(4);
  await expectNoPageScroll();
  await page.screenshot({ path: 'screenshots/HomeConsistency.png' });

  // Home opens on the graph chosen last.
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Consistency' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
  await page.getByRole('tab', { name: 'Dial-in' }).click();
  await expect(page.getByRole('region', { name: 'Graphs' })).toContainText('Score per shot');
  await page.reload();
  await expect(page.getByRole('tab', { name: 'Dial-in' })).toHaveAttribute('aria-selected', 'true');
});

test('Insights opens on What I like each time', async () => {
  await page.goto('/insights');
  await expect(page.getByRole('tab', { name: 'What I like' })).toHaveAttribute(
    'aria-selected',
    'true'
  );
});

test('saving a shot updates the header', async () => {
  await page.getByRole('link', { name: 'New shot' }).click();
  await page.getByRole('button', { name: 'Save shot' }).click();
  await expect(page.getByRole('status')).toContainText('Shot saved');
  await page.goto('/insights');
  await expect(page.getByText('From 215 shots · 9 beans')).toBeVisible();
});

test('rating a shot updates the score cards', async () => {
  await page.goto('/journal?unrated=1');
  await page
    .getByRole('button', { name: /^Rate the shot at / })
    .first()
    .click();
  const sheet = page.getByRole('region', { name: 'Rate the shot' });
  await sheet.getByRole('radio', { name: '9', exact: true }).click();
  await expect(sheet).toBeHidden();
  await page.goto('/insights');
  await expect(card(/leads your origins$/)).toContainText(
    'Average score ± 1 standard deviation · 97 rated shots'
  );
});
