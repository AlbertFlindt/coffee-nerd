import { describe, expect, it } from 'vitest';
import type { ShotFact } from './facts';
import { evaluateInsights, INSIGHTS, type InsightContext } from './definitions';
import { fact } from './fixtures';

const dimensions = { stepOptions: {}, machineFeatures: {} };
/** 12 Mondays, oldest first, ending with the week of the fixture's shots (2026-10-12). */
const WEEKS = Array.from({ length: 12 }, (_, i) =>
  new Date(Date.UTC(2026, 9, 12 - 7 * (11 - i))).toISOString().slice(0, 10)
);
const home: InsightContext = {
  weeks: WEEKS,
  today: '2026-10-17',
  homeBean: { id: 'bean-guji', name: 'Guji Hambela' },
  reportBean: { id: 'bean-guji', name: 'Guji Hambela', finished: false },
  method: 'espresso'
};
const card = (id: string, facts: ShotFact[], context: InsightContext = home) =>
  evaluateInsights(facts, dimensions, context, INSIGHTS).find((c) => c.id === id)!;
const shots = (n: number, overrides: Partial<ShotFact>, scores: number[] = [8]) =>
  Array.from({ length: n }, (_, i) => fact({ ...overrides, score: scores[i % scores.length] }));

describe('score by process (screen 23)', () => {
  const process = (facts: ShotFact[]) => card('score-by-process', facts);

  it('names the process with the highest median, and the one that sits lowest', () => {
    const result = process([
      ...shots(6, { process: 'natural' }, [7, 8, 9, 8, 10, 6]),
      ...shots(6, { process: 'washed' }, [4, 5, 7, 8, 9, 7])
    ]);
    expect(result.title).toBe('Naturals are your thing');
    expect(result.sentence).toBe(
      'Half of your natural shots score 8 or more. Washed coffees spread wider and sit lower.'
    );
    expect(result.chart).toMatchObject({
      kind: 'box',
      rows: [
        { label: 'Natural', n: 6, median: 8, min: 6, max: 10 },
        { label: 'Washed', n: 6, median: 7, min: 4, max: 9 }
      ],
      axis: { from: 0, to: 10 }
    });
    expect(result.basis).toBe(
      'Score by bean process · box = middle 50% · amber line = median · whiskers = full range · ' +
        'Natural and Washed have few shots, so treat with care'
    );
  });

  it('medians within half a point are no clear difference', () => {
    const result = process([
      ...shots(10, { process: 'natural' }, [8]),
      ...shots(10, { process: 'honey' }, [7, 8])
    ]);
    expect(result.title).toBe('No clear favorite bean process');
    expect(result.sentence).toBe(
      'Your bean processes score about the same: their medians are within half a point.'
    );
  });

  it('unrated shots are left out, never counted as 0', () => {
    const result = process([
      ...shots(5, { process: 'natural' }, [8]),
      ...shots(5, { process: 'washed' }, [6]),
      ...shots(4, { process: 'washed', score: null }).map((f) => ({ ...f, score: null }))
    ]);
    expect(result.chart).toMatchObject({ rows: [{ n: 5 }, { n: 5, min: 6 }] });
  });

  it('without two processes of 5 rated shots, the card says what is missing', () => {
    expect(process([])).toEqual({
      id: 'score-by-process',
      topic: 'like',
      title: 'Score by bean process',
      sentence: 'Rate 5 shots each from two bean processes to compare.',
      chart: null,
      basis: null
    });
    expect(process(shots(5, { process: 'natural' })).sentence).toBe(
      'Rate 5 shots of another bean process to compare.'
    );
    expect(
      process([...shots(7, { process: 'natural' }), ...shots(2, { process: 'washed' })]).sentence
    ).toBe('Rate 3 more washed shots to compare.');
    expect(
      process([...shots(7, { process: 'natural' }), ...shots(4, { process: 'honey' })]).sentence
    ).toBe('Rate 1 more honey shot to compare.');
  });

  it('a process with fewer than 5 rated shots is left out of the chart', () => {
    const result = process([
      ...shots(5, { process: 'natural' }, [9]),
      ...shots(5, { process: 'washed' }, [6]),
      ...shots(2, { process: 'honey' }, [7])
    ]);
    expect(result.chart).toMatchObject({ rows: [{ label: 'Natural' }, { label: 'Washed' }] });
  });

  it('rows run from the highest median down; on a tie, the higher average first', () => {
    const result = process([
      ...shots(5, { process: 'washed' }, [5, 7, 7]),
      ...shots(5, { process: 'honey' }, [6, 7, 8]),
      ...shots(5, { process: 'natural' }, [8, 9])
    ]);
    expect(result.chart).toMatchObject({
      rows: [{ label: 'Natural' }, { label: 'Honey' }, { label: 'Washed' }]
    });
    expect(result.sentence).toBe(
      'Half of your natural shots score 8 or more. Washed coffees spread wider and sit lower.'
    );
  });
});

describe('score by origin (screen 23)', () => {
  const origin = (facts: ShotFact[]) => card('score-by-origin', facts);

  it('names the origin with the highest average; its row is the amber one', () => {
    const result = origin([
      ...shots(10, { countryCode: 'ET' }, [8, 8, 9, 8]),
      ...shots(12, { countryCode: 'KE' }, [6, 8, 7, 9]),
      ...shots(10, { countryCode: 'BR' }, [5, 7, 6, 8])
    ]);
    expect(result.title).toBe('Ethiopia leads your origins');
    expect(result.sentence).toBe(
      'Highest average, and the tightest spread: you rarely miss with coffees from Ethiopia.'
    );
    expect(result.chart).toMatchObject({
      kind: 'mean-sigma',
      rows: [
        { label: 'Ethiopia', n: 10, top: true },
        { label: 'Kenya', n: 12, mean: 7.5, top: false },
        { label: 'Brazil', n: 10, mean: 6.4, top: false }
      ]
    });
    expect(result.basis).toBe('Average score ± 1 standard deviation · 32 rated shots');
  });

  it('without the tightest spread, the sentence compares the top two averages', () => {
    const result = origin([
      ...shots(10, { countryCode: 'ET' }, [6, 10]),
      ...shots(10, { countryCode: 'KE' }, [7])
    ]);
    expect(result.title).toBe('Ethiopia leads your origins');
    expect(result.sentence).toBe('Highest average: 8 against 7 for Kenya.');
  });

  it('averages within half a point are no clear difference', () => {
    const result = origin([
      ...shots(10, { countryCode: 'ET' }, [8]),
      ...shots(10, { countryCode: 'KE' }, [8, 7, 8, 8, 8, 8, 8, 8, 8, 8])
    ]);
    expect(result.title).toBe('No clear favorite origin');
    expect(result.sentence).toBe('Your top origins average within half a point of each other.');
    // No row is painted amber as a winner.
    expect(result.chart).toMatchObject({ rows: [{ top: false }, { top: false }] });
  });

  it('the axis starts below the lowest whisker', () => {
    const result = origin([
      ...shots(10, { countryCode: 'ET' }, [8]),
      ...shots(10, { countryCode: 'BR' }, [5, 7])
    ]);
    // Brazil: 6 ± 1.05, so its whisker starts at 4.9 and the axis at 2.
    expect(result.chart).toMatchObject({ axis: { from: 2, to: 10, ticks: [4, 6, 8, 10] } });
  });

  it('says how many more shots an origin needs', () => {
    expect(
      origin([...shots(6, { countryCode: 'ET' }), ...shots(1, { countryCode: 'KE' })]).sentence
    ).toBe('Rate 4 more shots from Kenya to compare.');
    expect(origin(shots(3, { countryCode: null })).sentence).toBe(
      'Rate 5 shots each from two origins to compare.'
    );
  });
});

describe('score by roaster', () => {
  const roaster = (facts: ShotFact[]) => card('score-by-roaster', facts);

  it('names the roaster with the highest average, as the origin card does', () => {
    const result = roaster([
      ...shots(10, { roaster: 'Nordlys Roasters' }, [8, 8, 9, 8]),
      ...shots(10, { roaster: 'Coffee Collective' }, [6, 8, 7, 9])
    ]);
    expect(result.topic).toBe('like');
    expect(result.title).toBe('Nordlys Roasters leads your roasters');
    expect(result.sentence).toBe(
      'Highest average, and the tightest spread: you rarely miss with Nordlys Roasters.'
    );
    expect(result.chart).toMatchObject({
      kind: 'mean-sigma',
      rows: [
        { label: 'Nordlys Roasters', n: 10, top: true },
        { label: 'Coffee Collective', n: 10, mean: 7.4, top: false }
      ]
    });
    expect(result.basis).toBe('Average score ± 1 standard deviation · 20 rated shots');
  });

  it('one roaster typed two ways counts as one', () => {
    const result = roaster([
      ...shots(3, { roaster: 'Nordlys Roasters' }),
      ...shots(2, { roaster: 'nordlys roasters' }),
      ...shots(5, { roaster: 'Coffee Collective' }, [7])
    ]);
    expect(result.chart).toMatchObject({ rows: [{ n: 5 }, { n: 5 }] });
  });

  it('averages within half a point are no clear difference', () => {
    const result = roaster([
      ...shots(5, { roaster: 'Nordlys Roasters' }, [8]),
      ...shots(5, { roaster: 'Coffee Collective' }, [8, 7, 8, 8, 8])
    ]);
    expect(result.title).toBe('No clear favorite roaster');
    expect(result.sentence).toBe('Your top roasters average within half a point of each other.');
  });

  it('says how many more shots a roaster needs; beans without a roaster are left out', () => {
    expect(
      roaster([
        ...shots(6, { roaster: 'Nordlys Roasters' }),
        ...shots(2, { roaster: 'Coffee Collective' })
      ]).sentence
    ).toBe('Rate 3 more shots from Coffee Collective to compare.');
    expect(roaster(shots(8, { roaster: null })).sentence).toBe(
      'Rate 5 shots each from two roasters to compare.'
    );
  });
});

describe('weekly average score (screen 24)', () => {
  const weekly = (facts: ShotFact[]) => card('weekly-score', facts);
  const week = (i: number, scores: number[]) =>
    scores.map((score) => fact({ week: WEEKS[i], score }));

  it('better and steadier when the line rises and the band narrows', () => {
    const result = weekly([
      ...week(0, [5, 7, 6, 8]),
      ...week(4, [6, 7]),
      ...week(8, [7, 8]),
      ...week(11, [8, 8, 7.5, 8.5])
    ]);
    expect(result.title).toBe('Better and steadier');
    expect(result.sentence).toBe(
      'Up 1.5 points in 12 weeks, and your spread halved: σ went from 1.3 to 0.4.'
    );
    expect(result.basis).toBe('Weekly average score · shaded band = ± 1 standard deviation');
    expect(result.chart).toMatchObject({
      kind: 'weekly',
      first: '11 weeks ago',
      last: 'This week',
      axis: { from: 5, to: 10, ticks: [6, 8] }
    });
  });

  it('a week with fewer than 2 rated shots is a gap, never 0', () => {
    const result = weekly([
      ...week(0, [6, 7]),
      ...week(1, [9]),
      ...week(2, [6, 7]),
      ...week(3, [6, 7]),
      ...week(5, [6, 7]),
      fact({ week: WEEKS[6], score: null })
    ]);
    const points = result.chart?.kind === 'weekly' ? result.chart.points : [];
    expect(points.map((p) => p.week)).toEqual(WEEKS);
    expect(points.map((p) => p.stats?.n ?? null)).toEqual([
      2,
      null,
      2,
      2,
      null,
      2,
      null,
      null,
      null,
      null,
      null,
      null
    ]);
    expect(result.title).toBe('Holding steady');
    expect(result.sentence).toBe(
      'About the same score over 6 weeks, and your spread stayed about the same.'
    );
  });

  it('falling scores and a wider spread are said too', () => {
    const result = weekly([
      ...week(0, [8, 8]),
      ...week(1, [8, 8.5]),
      ...week(2, [7, 8]),
      ...week(3, [5, 8])
    ]);
    expect(result.title).toBe('Scores are slipping');
    expect(result.sentence).toBe(
      'Down 1.5 points in 4 weeks, and your spread widened: σ went from 0 to 2.1.'
    );
  });

  it('needs 4 weeks with 2 rated shots each', () => {
    const result = weekly([...week(0, [6, 7]), ...week(1, [6, 7]), ...week(2, [7])]);
    expect(result).toMatchObject({
      title: 'Weekly average score',
      sentence: 'Rate 2 shots a week for 2 more weeks to see your progress.',
      chart: null
    });
  });
});

describe('shot time spread (screen 24, under Dial-in)', () => {
  const bell = (facts: ShotFact[], context: InsightContext = home) =>
    card('shot-time', facts, context);
  const times = (seconds: number[], overrides: Partial<ShotFact> = {}) =>
    seconds.map((t) => fact({ time: t * 1000, ...overrides }));

  it('each shot against its own recipe’s average, pooled over the bean’s reused recipes', () => {
    const result = bell([
      ...times([27, 28, 29]),
      // Another recipe 12 s slower: moving between recipes is not spread.
      ...times([40, 41], { recipeId: 'recipe-b' }),
      // One shot of a recipe says nothing about its spread.
      ...times([50], { recipeId: 'recipe-c' }),
      ...times([30], { beanId: 'another-bean' })
    ]);
    expect(result.topic).toBe('dial-in');
    expect(result.title).toBe('Your shot time is under control');
    // Pooled: (1 + 0 + 1 + 0.25 + 0.25) / (2 + 1) = 0.83, σ 0.9 s.
    expect(result.sentence).toBe(
      'On Guji Hambela, 2 in 3 shots land within ± 0.9 s of their recipe’s average.'
    );
    expect(result.basis).toBe(
      'Shot time against its recipe’s average · Guji Hambela · 5 shots on 2 recipes · σ 0.9 s'
    );
    expect(result.chart).toMatchObject({ kind: 'bell', mean: 0, n: 5 });
    if (result.chart?.kind !== 'bell') throw new Error('a bell');
    expect(result.chart.bins.map((b) => b.count)).toEqual([1, 2, 2]);
    expect(result.chart.axis.labels).toEqual(['−1 s', '0 s', '+1 s']);
  });

  it('a wide spread says the shot time wanders', () => {
    const result = bell(times([24, 26, 28, 30, 32]));
    expect(result.title).toBe('Your shot time wanders');
  });

  it('without a bean on Home or 5 shots on reused recipes, says what it needs', () => {
    expect(bell([], { ...home, homeBean: null }).sentence).toBe(
      'Add a bean on Home to see how steady its shot time is.'
    );
    expect(bell([...times([28, 28, 29]), fact({ time: null })])).toMatchObject({
      title: 'Shot time',
      sentence:
        'Brew 2 more shots of Guji Hambela on a recipe you have brewed before to see how steady your shot time is.',
      chart: null
    });
  });
});

describe('shot time by routine (screen 25)', () => {
  const routines = (facts: ShotFact[]) => card('routine-time', facts);
  const light = { routineId: 'routine-light', routineName: 'Light roast', recipeId: 'recipe-l' };
  const times = (seconds: number[], overrides: Partial<ShotFact> = {}) =>
    seconds.map((t) => fact({ time: t * 1000, recipeShots: seconds.length, ...overrides }));

  it('compares routines on the bean on Home with the rest of the recipe equal', () => {
    const result = routines([
      ...times([27, 28, 28, 29, 28]),
      ...times([25, 28, 31, 28, 30], light),
      // Another grind is another recipe: not compared.
      ...times([20, 40], { grind: 1500, recipeId: 'recipe-fine' }),
      // Another bean: not compared.
      ...times([20, 40, 20, 40, 20], { ...light, beanId: 'bean-other', recipeId: 'recipe-o' })
    ]);
    expect(result.title).toBe('Daily routine is more repeatable');
    expect(result.sentence).toBe(
      'Same bean, same recipe: your shot time wanders less with the Daily routine.'
    );
    expect(result.chart).toMatchObject({
      kind: 'mean-sigma',
      unit: 's',
      rows: [
        { label: 'Daily routine', n: 5, top: true },
        { label: 'Light roast', n: 5, top: false }
      ],
      axis: { from: 24, to: 32, unit: 's' }
    });
    expect(result.basis).toBe(
      'Guji Hambela only · average shot time ± 1 standard deviation · ' +
        'Daily routine and Light roast have few shots, so treat with care'
    );
  });

  it('routines that never shared a recipe are not compared', () => {
    const turbo = { routineId: 'routine-turbo', routineName: 'Turbo', recipeId: 'recipe-t' };
    const result = routines([
      // Daily on recipe A, with one Light roast shot beside it.
      ...times([27, 28, 29, 28, 28]),
      ...times([28], { ...light, recipeId: 'recipe-a-light' }),
      // Light roast on a finer recipe, with one Turbo shot beside it.
      ...times([25, 28, 31, 28, 30], { ...light, grind: 1500 }),
      ...times([28], { ...turbo, grind: 1500 })
    ]);
    expect(result.chart).toBeNull();
  });

  it('σ within 0.2 s is no clear difference; no row is amber', () => {
    const result = routines([
      ...times([27, 28, 29, 28, 28]),
      ...times([27, 28, 29, 28, 28], light)
    ]);
    expect(result.title).toBe('No clear difference between routines');
    expect(result.chart).toMatchObject({ rows: [{ top: false }, { top: false }] });
  });

  it('needs 2 routines with 5 comparable shots each', () => {
    expect(routines(times([27, 28, 29, 28, 28])).sentence).toBe(
      'Brew 5 shots of Guji Hambela with each of two routines, the rest of the recipe the same, to compare.'
    );
    expect(routines([...times([27, 28, 29, 28, 28]), ...times([27, 28], light)]).sentence).toBe(
      'Brew 3 more shots of Guji Hambela with another routine, the rest of the recipe the same, to compare.'
    );
  });
});

describe('most consistent beans (screen 25)', () => {
  const beans = (facts: ShotFact[]) => card('consistent-beans', facts);
  const bean = (id: string, recipes: number[][]) =>
    recipes.flatMap((scores, r) =>
      scores.map((score) =>
        fact({
          beanId: id,
          beanName: id,
          recipeId: `${id}-${r}`,
          recipeShots: scores.length,
          score
        })
      )
    );

  it('spread is pooled within each reused recipe; moving between recipes is not spread', () => {
    const result = beans([
      // Steady within each recipe, though the recipes score far apart.
      ...bean('Guji Hambela', [
        [5, 5, 6],
        [9, 9, 8]
      ]),
      ...bean('Huila', [[5, 7, 9, 6, 8]]),
      // A recipe brewed once does not count.
      ...bean('Cerrado', [[9], [2], [5], [7], [1]])
    ]);
    expect(result.title).toBe('Most consistent beans');
    expect(result.sentence).toBe(
      'Lower is steadier. Spread of scores once you found a recipe you reused.'
    );
    expect(result.chart).toMatchObject({
      kind: 'sigma-bars',
      rows: [
        { label: 'Guji Hambela', n: 6, top: true },
        { label: 'Huila', n: 5, top: false }
      ],
      axis: { from: 0, to: 2, ticks: [0, 0.5, 1, 1.5, 2] }
    });
    const rows = result.chart?.kind === 'sigma-bars' ? result.chart.rows : [];
    expect(rows[0].sigma).toBeCloseTo(Math.sqrt(1 / 3), 10);
    expect(result.basis).toBe(
      'Standard deviation of score · reused recipes only · ' +
        'Guji Hambela and Huila have few shots, so treat with care'
    );
  });

  it('screen 25: shows the four steadiest beans', () => {
    const result = beans(
      ['A', 'B', 'C', 'D', 'E'].flatMap((id, i) => bean(id, [[7, 7 + i, 7, 7 + i, 7]]))
    );
    expect(result.chart).toMatchObject({
      rows: [{ label: 'A' }, { label: 'B' }, { label: 'C' }, { label: 'D' }]
    });
  });

  it('needs 2 beans with 5 rated shots on reused recipes; σ within 0.2 is no winner', () => {
    expect(beans(bean('Guji Hambela', [[7, 8, 7, 8, 7]])).sentence).toBe(
      'Rate 5 shots each of two beans on recipes you reuse to compare.'
    );
    expect(
      beans([...bean('Guji Hambela', [[7, 8, 7, 8, 7]]), ...bean('Huila', [[7, 8]])]).sentence
    ).toBe('Rate 3 more shots of Huila on a recipe you reuse to compare.');
    const tie = beans([...bean('A', [[7, 8, 7, 8, 7]]), ...bean('B', [[7, 8, 7, 8, 8]])]);
    expect(tie.title).toBe('No bean is clearly steadier');
    expect(tie.chart).toMatchObject({ rows: [{ top: false }, { top: false }] });
  });
});

describe('score by grinder and by basket', () => {
  it('names the grinder with the highest average, as the roaster card does', () => {
    const result = card('score-by-grinder', [
      ...shots(5, { grinderId: 'niche', grinderName: 'Niche Zero' }, [9, 8]),
      ...shots(5, { grinderId: 'timemore', grinderName: 'Timemore 064S' }, [6, 7])
    ]);
    expect(result).toMatchObject({
      topic: 'comparisons',
      title: 'Niche Zero leads your grinders',
      chart: { kind: 'mean-sigma', rows: [{ label: 'Niche Zero' }, { label: 'Timemore 064S' }] }
    });
  });

  it('says what it needs with one grinder', () => {
    expect(card('score-by-grinder', shots(5, {})).sentence).toBe(
      'Rate 5 shots from another grinder to compare.'
    );
  });

  it('a basket card for espresso; for pour over it compares filters', () => {
    const baskets = [
      ...shots(5, { basketId: 'vst', basketName: 'VST · 18 g' }, [9]),
      ...shots(5, { basketId: 'stock', basketName: 'Stock · 18 g' }, [6])
    ];
    expect(card('score-by-basket', baskets).title).toBe('VST · 18 g leads your baskets');
    const pourOver = { ...home, method: 'pour_over' as const };
    expect(card('score-by-basket', [], pourOver)).toMatchObject({
      title: 'Score by filter',
      sentence: 'Rate 5 shots each from two filters to compare.'
    });
  });

  it('a cold brew has no basket card', () => {
    const coldBrew = { ...home, method: 'cold_brew' as const };
    expect(card('score-by-basket', [], coldBrew)).toBeUndefined();
  });
});

describe('score by flavor family', () => {
  const family = (facts: ShotFact[]) => card('score-by-family', facts);

  it('names the family whose shots score highest; a shot counts in each of its families', () => {
    const result = family([
      ...shots(5, { families: ['fruity'] }, [9, 8]),
      ...shots(5, { families: ['nutty_roasty', 'sweet'] }, [6, 7]),
      ...shots(4, { families: ['sweet'] }, [7])
    ]);
    expect(result).toMatchObject({
      topic: 'like',
      title: 'Fruity shots score highest',
      sentence: 'Shots with fruity notes average 8.6 against 6.7 for sweet.',
      chart: {
        kind: 'mean-sigma',
        rows: [
          { label: 'Fruity', n: 5 },
          { label: 'Sweet', n: 9 },
          { label: 'Nutty & roasty', n: 5 }
        ]
      }
    });
  });

  it('within half a point, no family leads; unrated shots and shots without notes are left out', () => {
    const result = family([
      ...shots(5, { families: ['fruity'] }, [8]),
      ...shots(5, { families: ['floral'] }, [8, 7]),
      ...shots(5, { families: ['fruity'], score: null }),
      ...shots(5, { families: [] }, [2])
    ]);
    expect(result.title).toBe('No clear favorite flavor family');
  });

  it('says what it needs', () => {
    expect(family(shots(3, { families: ['fruity'] })).sentence).toBe(
      'Rate 5 shots each with notes from two flavor families to compare.'
    );
  });
});

describe('sour or bitter by ratio', () => {
  const ratioCard = (facts: ShotFact[], context: InsightContext = home) =>
    card('balance-ratio', facts, context);
  const at = (ratio: number, balance: number | null) => fact({ ratio, balance });

  it('a longer ratio moving the taste toward bitter, per 0.1 of ratio', () => {
    const result = ratioCard([at(1800, -4), at(2000, -2), at(2200, 0), at(2400, 2)]);
    expect(result).toMatchObject({
      topic: 'dial-in',
      title: 'Longer ratios taste more bitter',
      sentence:
        'On Guji Hambela, each 0.1 longer ratio moves the taste about 1 point toward bitter.',
      chart: {
        kind: 'scatter',
        x: { measure: 'Ratio' },
        y: { measure: 'Balance', axis: { from: -10, to: 10, labels: ['Sour', '0', 'Bitter'] } },
        line: { slope: expect.closeTo(10, 6) }
      }
    });
  });

  it('a small slope is "barely"', () => {
    expect(ratioCard([at(1800, 0), at(2000, 0), at(2400, 1)]).title).toBe(
      'Ratio barely moves sour or bitter'
    );
  });

  it('the ratio axis runs on whole tenths around ratios that fall between them', () => {
    const result = ratioCard([at(1922, -1), at(2022, 0), at(2122, 1)]);
    expect(result.chart).toMatchObject({
      x: { axis: { from: 1.8, to: 2.3, ticks: [1.9, 2, 2.1, 2.2] } }
    });
  });

  it('reads only the bean on Home, and shots with a balance', () => {
    const result = ratioCard([
      at(1800, -4),
      at(2000, -2),
      at(2400, null),
      fact({ beanId: 'bean-kenya', ratio: 2400, balance: 4 })
    ]);
    expect(result.sentence).toBe(
      'Taste 1 more shot of Guji Hambela to see how the ratio moves sour and bitter.'
    );
  });

  it('needs two ratios, and a bean on Home', () => {
    expect(ratioCard([at(2000, 0), at(2000, 1), at(2000, -1)]).sentence).toBe(
      'Taste Guji Hambela at two ratios to see how the ratio moves sour and bitter.'
    );
    expect(ratioCard([], { ...home, homeBean: null }).sentence).toBe(
      'Add a bean on Home to see how the ratio moves sour and bitter.'
    );
  });
});
