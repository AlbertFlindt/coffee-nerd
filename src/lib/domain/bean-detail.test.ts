import { describe, expect, it } from 'vitest';
import { aboutLines, recipeHistory, recipeTitle, recipeValues } from './bean-detail';

describe('recipeTitle', () => {
  it('grind, dose, and the latest shot’s yield', () => {
    expect(
      recipeTitle({ grind: 1600, dose: 18000, yield: 36000 }, { grind: 100, dose: 100, yield: 100 })
    ).toBe('Grind 1.6 · 18.0 g → 36.0 g');
  });

  it('without a yield the arrow is left out', () => {
    expect(
      recipeTitle(
        { grind: 15000, dose: 18500, yield: null },
        { grind: 1000, dose: 100, yield: 100 }
      )
    ).toBe('Grind 15 · 18.5 g');
  });
});

describe('recipeValues', () => {
  const steps = { grind: 100, dose: 100, yield: 100, time: 100 };

  it('grind, in, the latest shot’s out, and the average time as small Metrics', () => {
    expect(
      recipeValues({ grind: 1600, dose: 18000, yield: 36000 }, [28000, 27000, 29000], steps)
    ).toEqual([
      { label: 'grind', value: '1.6', unit: null },
      { label: 'in g', value: '18.0', unit: null },
      { label: 'out g', value: '36.0', unit: null },
      { label: 'time', value: '28.0', unit: 's' }
    ]);
  });

  it('the average time is rounded to the time step’s decimals', () => {
    const time = (times: (number | null)[], step: number) =>
      recipeValues({ grind: 1600, dose: 18000, yield: null }, times, { ...steps, time: step })[3]
        .value;
    expect(time([25000, 27000, 27000], 100)).toBe('26.3');
    expect(time([25000, 26000], 500)).toBe('25.5');
  });

  it('a dash for no yield or no time entered; times not entered are left out', () => {
    const values = recipeValues({ grind: 15000, dose: 18500, yield: null }, [null], {
      ...steps,
      grind: 1000
    });
    expect(values.map((v) => v.value)).toEqual(['15', '18.5', '–', '–']);
    expect(
      recipeValues({ grind: 1600, dose: 18000, yield: null }, [null, 25000], steps)[3].value
    ).toBe('25.0');
  });
});

describe('recipeHistory', () => {
  it('reused for every shot after the first, "Tried once" for one', () => {
    expect(recipeHistory(5)).toEqual({ text: 'Reused 4x', reused: true });
    expect(recipeHistory(1)).toEqual({ text: 'Tried once', reused: false });
  });

  it('a recipe kept only by its Brew next mark is new', () => {
    expect(recipeHistory(0)).toEqual({ text: 'New recipe', reused: false });
  });
});

describe('aboutLines', () => {
  const guji = {
    roaster: 'Nordlys Roasters',
    countryCode: 'ET',
    region: 'Guji',
    process: 'natural' as const,
    variety: 'Heirloom',
    altitudeMinM: 1900,
    altitudeMaxM: 2100,
    roastLevel: 'light' as const,
    roastDate: '2026-10-04',
    status: 'open' as const
  };

  it('roaster; country · region · process; variety · altitude · roast level; roast date · status', () => {
    expect(aboutLines(guji, '2026-10-16')).toEqual([
      'Nordlys Roasters',
      'Ethiopia · Guji · Natural',
      'Heirloom · 1,900–2,100 m · Light',
      'Roasted 4 Oct · Open'
    ]);
  });

  it('what is not set is left out, and an empty line too', () => {
    expect(
      aboutLines(
        {
          ...guji,
          roaster: null,
          region: null,
          variety: null,
          altitudeMinM: null,
          altitudeMaxM: null,
          roastLevel: null,
          status: 'finished'
        },
        '2026-10-16'
      )
    ).toEqual(['Ethiopia · Natural', 'Roasted 4 Oct · Finished']);
  });
});
