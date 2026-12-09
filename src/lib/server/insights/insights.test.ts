import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { methodStart } from '../../domain/method';
import { openDatabase } from '../db/client';
import { addGear } from '../db/gear';
import { newId } from '../db/ids';
import { REFERENCE, seedReferenceSetup } from '../db/seed';
import { bean } from '../db/schema';
import { eq } from 'drizzle-orm';
import { saveShot } from '../db/shots';
import { loadInsights } from './insights';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-insights-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const T0 = Date.UTC(2026, 9, 17, 6, 0);
const DAY = 86_400_000;

function shot(
  db: ReturnType<typeof openDatabase>,
  ids: ReturnType<typeof seedReferenceSetup>,
  brewedAt: number,
  score: number | null,
  grind = 1600
) {
  saveShot(
    db,
    ids.userId,
    {
      id: newId(brewedAt),
      beanId: ids.beanId,
      machineId: ids.machineId,
      grinderId: ids.grinderId,
      basketId: ids.basketId,
      routineId: null,
      grind,
      dose: 18000,
      setup: { features: { ...REFERENCE.myFeatures }, routine: null },
      yield: 36000,
      time: 28000,
      taste: { score, balance: null, body: null, sweetness: null, aftertaste: null },
      tagIds: [],
      notes: null,
      brewedAt
    },
    brewedAt
  );
}

describe('loadInsights', () => {
  it('the header counts every shot and bean with a shot; every card says what it needs', () => {
    const db = openDatabase(join(dir, 'insights.db'));
    const ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
    const empty = loadInsights(db, ids.userId, T0);
    expect(empty).toMatchObject({ shots: 0, beans: 0 });
    expect(empty.cards.map((c) => [c.title, c.sentence, c.chart])).toEqual([
      ['Score by bean process', 'Rate 5 shots each from two bean processes to compare.', null],
      ['Score by origin', 'Rate 5 shots each from two origins to compare.', null],
      ['Score by roaster', 'Rate 5 shots each from two roasters to compare.', null],
      [
        'Score by flavor family',
        'Rate 5 shots each with notes from two flavor families to compare.',
        null
      ],
      ['Weekly average score', 'Rate 2 shots a week for 4 more weeks to see your progress.', null],
      ['Your bag in numbers', 'Brew 2 more shots of Guji Hambela to see its numbers.', null],
      ['Dial-in speed', 'Brew 3 shots each from two bags to see how fast you dial in.', null],
      [
        'Grind and shot time',
        'Brew Guji Hambela at two grind settings to see how grind moves your shot time.',
        null
      ],
      [
        'Sour or bitter by ratio',
        'Taste Guji Hambela at two ratios to see how the ratio moves sour and bitter.',
        null
      ],
      [
        'Shot time',
        'Brew 5 more shots of Guji Hambela on a recipe you have brewed before to see how steady your shot time is.',
        null
      ],
      [
        'Shots out of line',
        'Brew 5 shots of a bean at the same grind and dose to spot one that runs out of line.',
        null
      ],
      [
        'Shot time by routine',
        'Brew 5 shots of Guji Hambela with each of two routines, the rest of the recipe the same, to compare.',
        null
      ],
      [
        'Machine features',
        'Rate 5 shots each with a machine feature on and off, on the same bean, to compare.',
        null
      ],
      [
        'Most consistent beans',
        'Rate 5 shots each of two beans on recipes you reuse to compare.',
        null
      ],
      ['Score by grinder', 'Rate 5 shots each from two grinders to compare.', null],
      ['Score by basket', 'Rate 5 shots each from two baskets to compare.', null],
      ['Ratio', 'Brew 5 more shots with a yield to see your ratio.', null],
      ['Flow', 'Brew 5 more shots with a yield and a time to see how fast your shots flow.', null],
      ['When you brew', 'Brew 5 more shots to see when you brew.', null],
      ['Coffee per month', 'Brew a shot to start counting the coffee you go through.', null]
    ]);

    for (const score of [8, null])
      saveShot(
        db,
        ids.userId,
        {
          id: newId(T0),
          beanId: ids.beanId,
          machineId: ids.machineId,
          grinderId: ids.grinderId,
          basketId: ids.basketId,
          routineId: null,
          grind: 1600,
          dose: 18000,
          setup: { features: { ...REFERENCE.myFeatures }, routine: null },
          yield: 36000,
          time: 28000,
          taste: { score, balance: null, body: null, sweetness: null, aftertaste: null },
          tagIds: [],
          notes: null,
          brewedAt: T0
        },
        T0
      );
    const after = loadInsights(db, ids.userId, T0);
    expect(after).toMatchObject({ shots: 2, beans: 1 });
    // Two shots of one recipe: three more for the shot time spread, and the bag has its numbers.
    expect(after.cards.find((c) => c.id === 'shot-time')?.sentence).toBe(
      'Brew 3 more shots of Guji Hambela on a recipe you have brewed before to see how steady your shot time is.'
    );
    expect(after.cards.find((c) => c.id === 'bag-report')).toMatchObject({
      title: 'Guji Hambela so far',
      basis: 'The bean on Home · no bag finished yet'
    });
  });
  it('the weekly line ends with this week in the user time zone and spans 12 weeks', () => {
    const db = openDatabase(join(dir, 'weeks.db'));
    const ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
    // Monday 19 October, 00:30 in Copenhagen, is still Sunday in UTC.
    const now = Date.UTC(2026, 9, 18, 22, 30);
    const day = 86_400_000;
    // Two rated shots in each of this week and 3 earlier ones, and two 12 weeks back, out of range.
    for (const daysBack of [0, 0, 7, 7, 14, 14, 21, 21, 84, 84])
      shot(db, ids, now - daysBack * day, 7);
    const weekly = loadInsights(db, ids.userId, now).cards.find((c) => c.id === 'weekly-score')!;
    const points = weekly.chart?.kind === 'weekly' ? weekly.chart.points : [];
    expect(points.map((p) => p.week)).toHaveLength(12);
    expect(points[0].week).toBe('2026-08-03');
    expect(points[11]).toMatchObject({ week: '2026-10-19', stats: { n: 2 } });
    expect(points.filter((p) => p.stats !== null)).toHaveLength(4);
  });

  it('the bag card reads the last finished bag, else the bean on Home', () => {
    const db = openDatabase(join(dir, 'bags.db'));
    const ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
    for (const [minutes, grind] of [
      [0, 1600],
      [10, 1500],
      [20, 1500]
    ])
      shot(db, ids, T0 + minutes * 60_000, 7, grind);
    const bag = () => loadInsights(db, ids.userId, T0).cards.find((c) => c.id === 'bag-report')!;
    expect(bag()).toMatchObject({
      title: 'Guji Hambela so far',
      sentence: '3 shots over 1 day; you settled on your recipe after 1 shot.'
    });

    db.update(bean)
      .set({ status: 'finished', finishedAt: T0 + DAY })
      .where(eq(bean.id, ids.beanId))
      .run();
    expect(bag()).toMatchObject({
      title: 'Guji Hambela, the whole bag',
      basis: 'Your last finished bag · 17 October to 17 October'
    });
    expect(bag().chart).toMatchObject({
      kind: 'stats',
      tiles: [
        { label: 'Shots', value: '3' },
        { label: 'Coffee', value: '54 g' },
        { label: 'Days', value: '1' },
        { label: 'To dial in', value: '1 shot' },
        { label: 'Roast age', value: expect.stringMatching(/days?$/) },
        { label: 'Shot time', value: '28 s' },
        { label: '± spread', value: '0.0 s' },
        { label: 'Ratio', value: '1 : 2.0' },
        { label: 'Average score', value: '7' }
      ]
    });
  });
});

describe('Insights per brew method', () => {
  function withColdBrew(name: string) {
    const db = openDatabase(join(dir, name));
    const ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
    shot(db, ids, T0 + 1000, 8);
    shot(db, ids, T0 + 2000, 7);
    const brewerId = addGear(
      db,
      ids.userId,
      { kind: 'brewer', name: 'Mason jar', spec: { type: 'jar' } },
      T0
    );
    const start = methodStart('cold_brew');
    const brewedAt = T0 + 3000;
    saveShot(
      db,
      ids.userId,
      {
        id: newId(brewedAt),
        beanId: ids.beanId,
        machineId: brewerId,
        grinderId: ids.grinderId,
        basketId: null,
        routineId: null,
        grind: 3000,
        dose: start.dose,
        setup: { features: start.features, routine: null },
        yield: null,
        time: null,
        taste: { score: 6, balance: null, body: null, sweetness: null, aftertaste: null },
        tagIds: [],
        notes: null,
        brewedAt
      },
      brewedAt
    );
    return { db, ids };
  }

  it('opens on the method brewed last and counts only its shots', () => {
    const { db, ids } = withColdBrew('per-method-last.db');
    const page = loadInsights(db, ids.userId, T0 + DAY);
    expect(page).toMatchObject({
      method: 'cold_brew',
      methods: ['espresso', 'cold_brew'],
      shots: 1
    });
  });

  it('shows the method asked for, and only methods with shots', () => {
    const { db, ids } = withColdBrew('per-method-asked.db');
    expect(loadInsights(db, ids.userId, T0 + DAY, 'espresso')).toMatchObject({
      method: 'espresso',
      shots: 2
    });
    expect(loadInsights(db, ids.userId, T0 + DAY, 'pour_over').method).toBe('cold_brew');
  });

  it('with only espresso, no method is offered', () => {
    const db = openDatabase(join(dir, 'per-method-espresso.db'));
    const ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
    shot(db, ids, T0 + 1000, 8);
    expect(loadInsights(db, ids.userId, T0 + DAY)).toMatchObject({
      method: 'espresso',
      methods: ['espresso']
    });
  });
});
