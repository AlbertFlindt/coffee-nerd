import { describe, expect, it } from 'vitest';
import {
  careText,
  count,
  listText,
  scoreAxis,
  statText,
  TOPICS,
  weeklyAxis,
  timeAxis,
  sigmaAxis,
  decimalText,
  valueBins,
  signedText,
  ratioText,
  stepsAxis,
  spanAxis,
  dayCount,
  shortDate,
  monthName
} from './insights';

describe('insights wording', () => {
  it('statistics show at most one decimal, with a real minus sign', () => {
    expect(statText(8)).toBe('8');
    expect(statText(7.5)).toBe('7.5');
    expect(statText(8.024)).toBe('8');
    expect(statText(0.66)).toBe('0.7');
    expect(statText(-0.25)).toBe('−0.3');
  });

  it('counts and lists in plain words', () => {
    expect(count(1, 'shot')).toBe('1 shot');
    expect(count(214, 'shot')).toBe('214 shots');
    expect(listText(['Brazil'])).toBe('Brazil');
    expect(listText(['Brazil', 'Kenya'])).toBe('Brazil and Kenya');
    expect(listText(['Brazil', 'Honey', 'Kenya'])).toBe('Brazil, Honey and Kenya');
  });

  it('groups with fewer than 10 shots are named to treat with care', () => {
    expect(careText([{ label: 'Daily', n: 26 }])).toBeNull();
    expect(careText([{ label: 'Light roast', n: 6 }])).toBe(
      'Light roast has few shots, so treat with care'
    );
    expect(
      careText([
        { label: 'Brazil', n: 9 },
        { label: 'Kenya', n: 5 }
      ])
    ).toBe('Brazil and Kenya have few shots, so treat with care');
  });

  it('score axes run to 10 with even ticks; dot plots start below their lowest whisker', () => {
    expect(scoreAxis()).toEqual({ from: 0, to: 10, ticks: [2, 4, 6, 8, 10] });
    expect(scoreAxis(5.7)).toEqual({ from: 3, to: 10, ticks: [4, 6, 8, 10] });
    expect(scoreAxis(1)).toEqual({ from: 0, to: 10, ticks: [2, 4, 6, 8, 10] });
  });

  it('four topics, What I like first', () => {
    expect(TOPICS.map((t) => t.label)).toEqual([
      'What I like',
      'Progress',
      'Dial-in',
      'Comparisons',
      'Numbers'
    ]);
  });
});

describe('axes for screens 24 and 25', () => {
  it('the weekly line runs from below its band to 10, a tick every 2 points', () => {
    expect(weeklyAxis(4.8)).toEqual({ from: 4, to: 10, ticks: [5, 7, 9] });
    expect(weeklyAxis(-0.5)).toEqual({ from: 0, to: 10, ticks: [1, 3, 5, 7, 9] });
  });

  it('screen 25: a time axis a second beyond the whiskers, in even seconds', () => {
    expect(timeAxis(26.5, 30.5)).toEqual({
      from: 24,
      to: 32,
      ticks: [24, 26, 28, 30, 32],
      unit: 's'
    });
  });

  it('σ bars start at zero; the axis reaches at least 2', () => {
    expect(sigmaAxis(1.3)).toEqual({ from: 0, to: 2, ticks: [0, 0.5, 1, 1.5, 2] });
    expect(sigmaAxis(2.2).to).toBe(2.5);
  });

  it('the bell curve bins whole seconds, with half a second of room each side, labels on round values', () => {
    const { bins, axis } = valueBins([25.2, 26.5, 26.9, 27.4, 31], {
      width: 1,
      label: (v) => `${v} s`
    });
    expect(bins).toEqual([
      { from: 24.5, to: 25.5, count: 1 },
      { from: 25.5, to: 26.5, count: 0 },
      { from: 26.5, to: 27.5, count: 3 },
      { from: 27.5, to: 28.5, count: 0 },
      { from: 28.5, to: 29.5, count: 0 },
      { from: 29.5, to: 30.5, count: 0 },
      { from: 30.5, to: 31.5, count: 1 }
    ]);
    expect(axis).toEqual({
      from: 24,
      to: 32,
      ticks: [26, 28, 30],
      labels: ['26 s', '28 s', '30 s']
    });
  });

  it('screens 24, 25: seconds and σ keep one decimal', () => {
    expect(decimalText(27.95)).toBe('28.0');
    expect(decimalText(26.54)).toBe('26.5');
  });
});

describe('the numbers behind the new cards', () => {
  it('signed values keep their sign, with a real minus', () => {
    expect(signedText(2.04)).toBe('+2');
    expect(signedText(-2.5)).toBe('−2.5');
    expect(signedText(0)).toBe('0');
  });

  it('a ratio reads as on the shot form', () => {
    expect(ratioText(2.06)).toBe('1 : 2.1');
    expect(ratioText(2)).toBe('1 : 2.0');
  });

  it('a distribution counts values into bins centred on multiples of the width', () => {
    const { bins, axis } = valueBins([2.01, 2.04, 2.12, 2.3], {
      width: 0.1,
      label: (v) => v.toFixed(1)
    });
    expect(bins.map((b) => b.count)).toEqual([2, 1, 0, 1]);
    expect(bins[0].from).toBeCloseTo(1.95, 9);
    expect(bins[3].to).toBeCloseTo(2.35, 9);
    expect(axis.from).toBeCloseTo(1.9, 9);
    expect(axis.to).toBeCloseTo(2.4, 9);
    expect(axis.ticks.map((t) => Math.round(t * 10) / 10)).toEqual([2, 2.1, 2.2, 2.3]);
    expect(axis.labels).toEqual(['2.0', '2.1', '2.2', '2.3']);
  });

  it('one far-off value widens the bins rather than making hundreds of them', () => {
    const { bins } = valueBins([2, 2.1, 2.1, 22], { width: 0.1, label: String });
    expect(bins.length).toBeLessThanOrEqual(41);
    expect(bins[0].to - bins[0].from).toBeCloseTo(0.5, 9);
  });

  it('a wide distribution labels fewer bins, never more than 6', () => {
    const { axis } = valueBins([0, 30], { width: 1, label: String });
    expect(axis.ticks).toEqual([0, 10, 20, 30]);
    // Flow from 0.6 g/s: every fifth bin, on 0.5 and 1.0, not 0.6 and 1.1.
    const flow = valueBins([0.62, 1.2, 1.94], { width: 0.1, label: (v) => v.toFixed(1) });
    expect(flow.axis.labels).toEqual(['1.0', '1.5']);
  });

  it('a grind axis has a step of room each side and a tick per dial step, at most 6', () => {
    expect(stepsAxis(2, 2.5, 0.25)).toEqual({ from: 1.75, to: 2.75, ticks: [2, 2.25, 2.5] });
    expect(stepsAxis(1, 4, 0.1).ticks).toEqual([1, 2, 3, 4]);
  });

  it('a span axis picks round ticks for the values it holds', () => {
    expect(spanAxis(22, 64, 's')).toEqual({
      from: 20,
      to: 70,
      ticks: [20, 30, 40, 50, 60, 70],
      unit: 's'
    });
    expect(spanAxis(26, 33, 's')).toEqual({
      from: 24,
      to: 34,
      ticks: [24, 26, 28, 30, 32, 34],
      unit: 's'
    });
    expect(spanAxis(0, 630)).toEqual({ from: 0, to: 800, ticks: [0, 200, 400, 600, 800] });
  });

  it('days count both ends', () => {
    expect(dayCount('2026-11-03', '2026-11-03')).toBe(1);
    expect(dayCount('2026-10-30', '2026-11-02')).toBe(4);
  });
});

describe('dates on cards', () => {
  it('a day reads without its year, a month by its name', () => {
    expect(shortDate('2026-11-24')).toBe('24 November');
    expect(shortDate('2026-01-05')).toBe('5 January');
    expect(monthName('2026-12')).toBe('December');
  });
});
