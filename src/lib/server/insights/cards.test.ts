import { describe, expect, it } from 'vitest';
import { shotsToSettle } from './bags';
import { evaluateInsights, INSIGHTS, type InsightContext } from './definitions';
import type { ShotFact } from './facts';
import { fact } from './fixtures';

const dimensions = { stepOptions: {}, machineFeatures: {} };
const home: InsightContext = {
  weeks: ['2026-10-12'],
  today: '2026-10-17',
  homeBean: { id: 'bean-guji', name: 'Guji Hambela' },
  reportBean: { id: 'bean-guji', name: 'Guji Hambela', finished: false },
  method: 'espresso'
};
const card = (id: string, facts: ShotFact[], context: InsightContext = home) =>
  evaluateInsights(facts, dimensions, context, INSIGHTS).find((c) => c.id === id)!;
/** Shots at [grind, seconds], with the grinder's 0.25 step. */
const ground = (shots: [number, number][], overrides: Partial<ShotFact> = {}) =>
  shots.map(([grind, seconds]) =>
    fact({ grind: grind * 1000, time: seconds * 1000, grindStep: 250, ...overrides })
  );

describe('grind and shot time', () => {
  it('says how many seconds one dial step moves the time, past one odd shot', () => {
    const result = card(
      'grind-time',
      ground([
        [2, 30],
        [2, 31],
        [2, 32],
        [2, 64],
        [2.5, 26],
        [2.5, 27],
        [2.5, 28]
      ])
    );
    expect(result.topic).toBe('dial-in');
    // The line falls 9 s per whole grind, so 2.25 s per 0.25 step.
    expect(result.title).toBe('About 2.3 s per grind step');
    expect(result.sentence).toBe('On Guji Hambela, each 0.25 lower on the dial adds about 2.3 s.');
    expect(result.basis).toBe(
      'Guji Hambela · 7 timed shots at 2 grinds · the line follows most shots, so one odd shot barely moves it'
    );
    expect(result.chart).toMatchObject({
      kind: 'scatter',
      x: { axis: { from: 1.75, to: 2.75, ticks: [2, 2.25, 2.5] } },
      line: { slope: -9 }
    });
  });

  it('a coarser grind that runs longer is said the other way round', () => {
    const result = card(
      'grind-time',
      ground([
        [2, 25],
        [3, 29],
        [4, 33]
      ])
    );
    expect(result.sentence).toBe('On Guji Hambela, each 0.25 higher on the dial adds about 1 s.');
  });

  it('a flat line says grind barely moves the time', () => {
    const result = card(
      'grind-time',
      ground([
        [2, 28],
        [3, 28],
        [4, 28.2]
      ])
    );
    expect(result.title).toBe('Grind barely moves your shot time');
  });

  it('needs 3 timed shots at 2 grinds of the bean on Home', () => {
    expect(card('grind-time', ground([[2, 28]]), { ...home, homeBean: null }).sentence).toBe(
      'Add a bean on Home to see how grind moves its shot time.'
    );
    expect(
      card(
        'grind-time',
        ground([
          [2, 28],
          [2, 29],
          [2, 30]
        ])
      ).sentence
    ).toBe('Brew Guji Hambela at two grind settings to see how grind moves your shot time.');
    expect(
      card(
        'grind-time',
        ground([
          [2, 28],
          [2.5, 26]
        ])
      ).sentence
    ).toBe('Brew 1 more shot of Guji Hambela to see how grind moves your shot time.');
  });

  it('only shots on the grinder of the latest shot: one dial scale', () => {
    const result = card('grind-time', [
      ...ground(
        [
          [14, 30],
          [16, 25]
        ],
        { grinderId: 'old' }
      ),
      ...ground([
        [2, 30],
        [2.5, 26],
        [2.5, 27]
      ])
    ]);
    expect(result.basis).toMatch(/^Guji Hambela · 3 timed shots at 2 grinds/);
  });

  it('other beans and shots without a time are left out', () => {
    const result = card('grind-time', [
      ...ground([
        [2, 30],
        [2.5, 26]
      ]),
      ...ground([[3, 20]], { beanId: 'another' }),
      fact({ grind: 3000, time: null })
    ]);
    expect(result.chart).toBeNull();
  });
});

describe('shots out of line', () => {
  it('lists a shot far from at least 4 shots of the same bean, grind and dose, latest first', () => {
    const result = card('out-of-line', [
      ...ground([
        [2, 30],
        [2, 31],
        [2, 32],
        [2, 31]
      ]),
      fact({ grind: 2000, time: 64000, shotId: 'choked', localDay: '2026-11-24' })
    ]);
    expect(result.title).toBe('1 shot ran out of line');
    expect(result.chart).toEqual({
      kind: 'shots',
      rows: [
        {
          shotId: 'choked',
          label: 'Guji Hambela · 24 November',
          value: '64 s',
          note: '+33 s on its usual 31 s'
        }
      ]
    });
    expect(result.basis).toBe(
      'Shot time more than 3 standard deviations from at least 4 shots like it · 5 shots checked'
    );
  });

  it('a tight group does not flag a shot a second or two off', () => {
    const result = card(
      'out-of-line',
      ground([
        [2, 30],
        [2, 30],
        [2, 30],
        [2, 30],
        [2, 32]
      ])
    );
    expect(result).toMatchObject({ title: 'No shot ran out of line', chart: null });
  });

  it('another grind, bean, grinder or a dose more than 0.2 g off is not a shot like it', () => {
    const result = card('out-of-line', [
      ...ground([[2, 30]]),
      ...ground([[2, 30]], { grinderId: 'another' }),
      ...ground([[2.25, 30]]),
      ...ground([[2, 30]], { beanId: 'another' }),
      ...ground([[2, 30]], { dose: 18300 }),
      ...ground([[2, 60]])
    ]);
    expect(result.sentence).toBe(
      'Brew 5 shots of a bean at the same grind and dose to spot one that runs out of line.'
    );
  });
});

describe('machine features on and off', () => {
  const brewed = (on: boolean, scores: number[], overrides: Partial<ShotFact> = {}) =>
    scores.map((score) =>
      fact({
        score,
        setup: {
          features: { prefusion: { label: 'Prefusion', on, ...(on ? { value: 3000 } : {}) } },
          routine: null
        },
        ...overrides
      })
    );

  it('compares the score with a feature on and off on beans brewed both ways', () => {
    const result = card('feature-on-off', [
      ...brewed(true, [8, 8, 7, 8, 8]),
      ...brewed(false, [6, 7, 6, 6, 7]),
      // Brewed one way only: tells nothing about the feature.
      ...brewed(false, [3, 3, 3], { beanId: 'other', beanName: 'Other' })
    ]);
    expect(result.topic).toBe('comparisons');
    expect(result.title).toBe('Your shots score higher with Prefusion switched on');
    expect(result.sentence).toBe('Same beans, brewed both ways: 7.8 on against 6.4 off.');
    expect(result.chart).toMatchObject({
      kind: 'mean-sigma',
      rows: [
        { label: 'On', n: 5, top: true },
        { label: 'Off', n: 5, top: false }
      ]
    });
    expect(result.basis).toBe(
      'Prefusion · Guji Hambela only, each bean’s own level taken out · average score ± 1 standard deviation · ' +
        'On and Off have few shots, so treat with care'
    );
  });

  it('a good bean brewed mostly one way does not make that way look better', () => {
    const result = card('feature-on-off', [
      ...brewed(true, Array(10).fill(8), { beanId: 'a', beanName: 'A' }),
      ...brewed(false, [8], { beanId: 'a', beanName: 'A' }),
      ...brewed(true, [5], { beanId: 'b', beanName: 'B' }),
      ...brewed(false, Array(10).fill(5), { beanId: 'b', beanName: 'B' })
    ]);
    expect(result.title).toBe('Prefusion makes no clear difference');
    expect(result.sentence).toBe('Same beans, brewed both ways: 6.5 on against 6.5 off.');
  });

  it('within half a point is no clear difference', () => {
    const result = card('feature-on-off', [
      ...brewed(true, [7, 7, 7, 7, 8]),
      ...brewed(false, [7, 7, 7, 7, 7])
    ]);
    expect(result.title).toBe('Prefusion makes no clear difference');
  });

  it('says how many more shots the shorter side needs; unrated shots do not count', () => {
    const result = card('feature-on-off', [
      ...brewed(true, [8, 8, 8]),
      ...brewed(true, [8], { score: null }),
      ...brewed(false, [6, 6, 6, 6, 6])
    ]);
    expect(result.sentence).toBe(
      'Brew 2 more rated shots with Prefusion switched on, on a bean you also brew with it switched off, to compare.'
    );
    expect(card('feature-on-off', brewed(true, [8, 8, 8, 8, 8])).sentence).toBe(
      'Rate 5 shots each with a machine feature on and off, on the same bean, to compare.'
    );
  });
});

describe('bags', () => {
  it('a re-bought bag of the same bean is told apart by its number', () => {
    const result = card('dial-in-speed', [
      ...['a', 'b', 'b'].map((recipeId) =>
        fact({ beanId: 'crema-1', beanName: 'Crema', recipeId })
      ),
      ...['c', 'c', 'c'].map((recipeId) => fact({ beanId: 'crema-2', beanName: 'Crema', recipeId }))
    ]);
    expect(result.chart).toMatchObject({
      rows: [{ label: 'Crema' }, { label: 'Crema (2)' }]
    });
  });

  const bag = (beanId: string, recipes: string[]) =>
    recipes.map((recipeId) => fact({ beanId, beanName: beanId, recipeId }));

  it('a bag settles on the recipe it was brewed most with; the shots before it are the dial-in', () => {
    expect(shotsToSettle(bag('a', ['r1', 'r2', 'r3', 'r3', 'r3']))).toBe(2);
    expect(shotsToSettle(bag('a', ['r1', 'r1', 'r2']))).toBe(0);
    // A tie goes to the recipe brewed first.
    expect(shotsToSettle(bag('a', ['r1', 'r2', 'r2', 'r1']))).toBe(0);
  });

  it('dial-in speed compares the latest bag with the bags before', () => {
    const result = card('dial-in-speed', [
      ...bag('Crema', ['a', 'b', 'c', 'c', 'c', 'c']),
      ...bag('Huila', ['d', 'e', 'f', 'g', 'g', 'g']),
      ...bag('Espresso', ['h', 'i', 'i', 'i']),
      // Too few shots to count.
      ...bag('Sample', ['j', 'k'])
    ]);
    expect(result.topic).toBe('progress');
    expect(result.title).toBe('You dial in faster');
    expect(result.sentence).toBe(
      'Espresso settled on its recipe after 1 shot, against 2.5 on average for the bags before.'
    );
    expect(result.chart).toMatchObject({
      kind: 'bars',
      rows: [
        { label: 'Crema', value: 2, right: '2' },
        { label: 'Huila', value: 3, right: '3' },
        { label: 'Espresso', value: 1, right: '1' }
      ]
    });
  });

  it('dial-in speed needs two bags of 3 shots', () => {
    expect(card('dial-in-speed', bag('Crema', ['a', 'a', 'a'])).chart).toBeNull();
  });
});

describe('numbers', () => {
  it('the ratio as a distribution, with where 2 in 3 shots land', () => {
    const result = card(
      'ratio',
      [2000, 2000, 2100, 2100, 2200].map((ratio) => fact({ ratio }))
    );
    expect(result.topic).toBe('numbers');
    expect(result.title).toBe('Your ratio is 1 : 2.1');
    expect(result.sentence).toBe('2 in 3 shots land between 1 : 2.0 and 1 : 2.2.');
    expect(result.chart).toMatchObject({ kind: 'bell', n: 5 });
    expect(result.basis).toBe('Yield per gram of dose · 5 shots · σ 0.1');
  });

  it('flow is yield per second of shot time, for shots with both', () => {
    const result = card('flow', [
      ...[30, 30, 36, 36, 36].map((t) => fact({ yield: 36000, time: t * 1000 })),
      fact({ time: null })
    ]);
    expect(result.title).toBe('Your shots flow at 1.1 g/s');
    expect(result.basis).toBe('Yield per second of shot time · 5 shots · σ 0.1 g/s');
  });

  it('when you brew: shots per weekday and hour, the busiest hour and day', () => {
    // 2026-10-12 is a Monday, 2026-10-14 a Wednesday.
    const result = card('brewing-hours', [
      fact({ localDay: '2026-10-12', localHour: 6 }),
      fact({ localDay: '2026-10-14', localHour: 6 }),
      fact({ localDay: '2026-10-14', localHour: 6 }),
      fact({ localDay: '2026-10-14', localHour: 12 }),
      fact({ localDay: '2026-10-18', localHour: 9 })
    ]);
    expect(result.title).toBe('Your coffee hour is 06:00');
    expect(result.sentence).toBe(
      '60% of your shots are brewed between 06:00 and 07:00; Wednesday is your busiest day.'
    );
    if (result.chart?.kind !== 'heatmap') throw new Error('a heatmap');
    expect(result.chart.hours).toEqual([6, 7, 8, 9, 10, 11, 12]);
    expect(result.chart.counts[2]).toEqual([2, 0, 0, 0, 0, 0, 1]);
    expect(result.chart.counts[6]).toEqual([0, 0, 0, 1, 0, 0, 0]);
  });

  it('coffee per month: grams of dose per month from the first, the last 30 days in the title', () => {
    const result = card(
      'coffee-per-month',
      [
        fact({ localDay: '2026-09-02', dose: 18000 }),
        fact({ localDay: '2026-10-01', dose: 18000 }),
        fact({ localDay: '2026-10-16', dose: 18000 }),
        fact({ localDay: '2026-10-17', dose: 17500 })
      ],
      { ...home, today: '2026-10-17' }
    );
    expect(result.title).toBe('54 g of coffee in 30 days');
    expect(result.sentence).toBe('3 shots, about 0.1 a day. 72 g in all since September.');
    expect(result.chart).toMatchObject({
      kind: 'bars',
      rows: [
        { label: 'September', value: 18, right: '18 g' },
        { label: 'October so far', value: 54, right: '54 g' }
      ]
    });
  });
});
