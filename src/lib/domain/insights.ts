// Insights (screens 23–25): what a card shows, as data the server fills and the components
// draw. Pure: the wording helpers here are shared by every insight definition.
import { histogram } from './statistics';

export type Topic = 'like' | 'progress' | 'dial-in' | 'comparisons' | 'numbers';

/** The topic chips in their order; Insights opens on the first. */
export const TOPICS: readonly { id: Topic; label: string }[] = [
  { id: 'like', label: 'What I like' },
  { id: 'progress', label: 'Progress' },
  { id: 'dial-in', label: 'Dial-in' },
  { id: 'comparisons', label: 'Comparisons' },
  { id: 'numbers', label: 'Numbers' }
];

/** One row of a box plot: the middle half as the box, the median, the full range as whiskers. */
export type BoxRow = {
  label: string;
  n: number;
  min: number;
  q1: number;
  median: number;
  q3: number;
  max: number;
};

/** One row of an average ± 1 σ dot plot; `top`, the clear winner, is amber, the rest cream. */
export type DotRow = { label: string; n: number; mean: number; sigma: number; top: boolean };

/** One bar of σ per group (screen 25): lower is steadier; `top` is the steadiest, in amber. */
export type BarRow = { label: string; n: number; sigma: number; top: boolean };

/** One week of the weekly line: its Monday, and no stats when too few rated shots, a gap. */
export type WeekStats = { mean: number; sigma: number; n: number };
export type WeekPoint = { week: string; stats: WeekStats | null };

/** One bar of a histogram: the values from `from` up to `to`. */
export type HistogramBin = { from: number; to: number; count: number };

/**
 * The value axis: its range and the labelled ticks, all in the measure's own units ("24 s"). `labels`,
 * when given, are the ticks' words in the same order ("1 : 2.0", "+2 s").
 */
export type Axis = { from: number; to: number; ticks: number[]; unit?: string; labels?: string[] };

/** One point of a scatter chart; `shotId` lets a tap name the shot. */
export type ScatterPoint = { x: number; y: number; shotId: string };

/** One shot in a list of shots, opened by a tap: "Espresso · 24 Nov", "64 s", "+33 s on its usual 31 s". */
export type ShotRow = { shotId: string; label: string; value: string; note: string };

/** One figure of a bag's numbers: "Shots", "16". */
export type StatTile = { label: string; value: string };

/** One bar from zero; `right` is its figure as shown, `top` the amber one when there is one. */
export type ValueBar = { label: string; value: number; right: string; tip: string; top: boolean };

export type Chart =
  | { kind: 'box'; measure: string; rows: BoxRow[]; axis: Axis }
  | { kind: 'mean-sigma'; measure: string; unit?: string; rows: DotRow[]; axis: Axis }
  | {
      kind: 'weekly';
      measure: string;
      /** Oldest week first, ending with this week. */
      points: WeekPoint[];
      axis: Axis;
      /** The labels under the first and the last week ("12 weeks ago", "This week"). */
      first: string;
      last: string;
    }
  | {
      kind: 'bell';
      measure: string;
      unit: string;
      bins: HistogramBin[];
      mean: number;
      sigma: number;
      n: number;
      axis: Axis;
      /** What the values are, for screen readers ("shot time against each recipe's average"). */
      about?: string;
    }
  | { kind: 'sigma-bars'; measure: string; rows: BarRow[]; axis: Axis }
  | {
      kind: 'scatter';
      x: { measure: string; axis: Axis };
      y: { measure: string; unit: string; axis: Axis };
      points: ScatterPoint[];
      /** The robust line through the points; null when it cannot be drawn. */
      line: { slope: number; intercept: number } | null;
    }
  | { kind: 'shots'; rows: ShotRow[] }
  | { kind: 'stats'; tiles: StatTile[] }
  | { kind: 'bars'; measure: string; rows: ValueBar[]; axis: Axis }
  | {
      kind: 'heatmap';
      /** Row names, Monday first. */
      rows: string[];
      /** The hours shown, from the earliest to the latest hour brewed. */
      hours: number[];
      /** Shots per row and hour. */
      counts: number[][];
    };

/**
 * A card: one finding as a title and a sentence, its chart and its basis. Without enough data
 * the chart is left out and the sentence says what is missing.
 */
export type InsightCard = {
  id: string;
  topic: Topic;
  title: string;
  sentence: string;
  chart: Chart | null;
  basis: string | null;
};

/** "8", "7.5", "−0.3": a statistic with at most one decimal, as on screens 23–25. */
export function statText(value: number): string {
  // Half away from zero, as everywhere else (units.ts).
  const rounded = (Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return text.replace('-', '−');
}

/** "27.9", "28.0", "1.0": always one decimal, for seconds and σ as on screens 24 and 25. */
export function decimalText(value: number): string {
  return ((Math.sign(value) * Math.round(Math.abs(value) * 10)) / 10).toFixed(1);
}

/** "1 shot", "38 shots". */
export function count(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "Brazil", "Brazil and Kenya", "Brazil, Honey and Kenya". */
export function listText(items: readonly string[]): string {
  if (items.length <= 1) return items.join('');
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`;
}

/** Medians and averages of scores within 0.5 points are "no clear difference" (Insights and Home). */
export const CLEAR_POINTS = 0.5;

/** The basis line names each group with fewer than 10 shots, to treat with care (screen 25). */
export const CARE_BELOW = 10;

export function careText(rows: readonly { label: string; n: number }[]): string | null {
  const few = rows.filter((r) => r.n < CARE_BELOW).map((r) => r.label);
  if (few.length === 0) return null;
  return `${listText(few)} ${few.length === 1 ? 'has' : 'have'} few shots, so treat with care`;
}

/**
 * A score axis to 10 with a tick at each even number above its start (honest axes on scores).
 * Box plots start at 0; dot plots start 2 points below their lowest whisker, rounded down, so the
 * whiskers have room (screen 23: 3 to 10 for whiskers from 5.7).
 */
export function scoreAxis(lowest: number | null = null): Axis {
  const from = lowest === null ? 0 : Math.max(0, Math.floor(lowest - 2));
  const ticks: number[] = [];
  for (let t = Math.floor(from / 2) * 2 + 2; t <= 10; t += 2) ticks.push(t);
  return { from, to: 10, ticks };
}

/**
 * The weekly line's score axis (screen 24): from the lowest band edge, rounded down, to 10, with a tick
 * every 2 points from one above the start (5, 7, 9 for a band from 4.8).
 */
export function weeklyAxis(lowest: number): Axis {
  const from = Math.max(0, Math.floor(lowest));
  const ticks: number[] = [];
  for (let t = from + 1; t < 10; t += 2) ticks.push(t);
  return { from, to: 10, ticks };
}

/**
 * A time axis around averages ± 1 σ (screen 25: 24 to 32 s for 26.5 to 30.5 s): a second beyond the
 * outermost whiskers, out to even seconds, with a tick every 2 seconds.
 */
export function timeAxis(lowest: number, highest: number): Axis {
  const from = Math.max(0, Math.floor((lowest - 1) / 2) * 2);
  const to = Math.ceil((highest + 1) / 2) * 2;
  const ticks: number[] = [];
  for (let t = from; t <= to; t += 2) ticks.push(t);
  return { from, to, ticks, unit: 's' };
}

/** A σ axis from 0 (bars start at zero) to at least 2, with a tick every half point (screen 25). */
export function sigmaAxis(highest: number): Axis {
  const to = Math.max(2, Math.ceil(highest * 2) / 2);
  const ticks: number[] = [];
  for (let t = 0; t <= to + 1e-9; t += 0.5) ticks.push(t);
  return { from: 0, to, ticks };
}

/** "+2", "−2.5", "0": a difference with its sign and at most one decimal. */
export function signedText(value: number): string {
  const text = statText(value);
  return text === '0' || text.startsWith('−') ? text : `+${text}`;
}

/** "1 : 2.1": a ratio (yield per gram of dose) as the shot form shows it. */
export function ratioText(value: number): string {
  return `1 : ${decimalText(value)}`;
}

/** At most 6 labelled ticks: every first, second, fifth … bin. */
const MAX_TICKS = 6;
const MAX_BINS = 40;

/**
 * A distribution's bins, `width` wide and centred on multiples of it, with half a bin of room each
 * side and labels (`label`) under at most 6 bins: every bin, or those on multiples of 2, 5, 10 … bins.
 */
export function valueBins(
  values: readonly number[],
  { width, label }: { width: number; label: (value: number) => string }
): { bins: HistogramBin[]; axis: Axis } {
  // One far-off value (a mistyped yield) must not make hundreds of hairline bins: past 40 bins,
  // they widen to a whole multiple of the width.
  const extent = Math.max(...values) - Math.min(...values);
  width = Math.max(1, Math.ceil(extent / width / MAX_BINS)) * width;
  // Shifted by half a bin, the histogram's bins are centred on multiples of the width.
  const bins = histogram(
    values.map((v) => v + width / 2),
    { binWidth: width }
  ).map((b) => ({ from: b.from - width / 2, to: b.to - width / 2, count: b.count }));
  const centre = (b: HistogramBin) => (b.from + b.to) / 2;
  const every = [1, 2, 5, 10, 20, 50].find((k) => Math.ceil(bins.length / k) <= MAX_TICKS) ?? 100;
  // Labels on round values: the bins whose centre is a multiple of `every` bins.
  const ticks = bins.map(centre).filter((c) => Math.round(c / width) % every === 0);
  return {
    bins,
    axis: {
      from: bins[0].from - width / 2,
      to: bins[bins.length - 1].to + width / 2,
      ticks,
      labels: ticks.map(label)
    }
  };
}

/** A dial axis (grind): one step of room each side, a tick on every 1st, 2nd, 4th … step, at most 6. */
export function stepsAxis(lowest: number, highest: number, step: number): Axis {
  const round = (v: number) => Math.round(v * 1000) / 1000;
  const from = round(lowest - step);
  const to = round(highest + step);
  const steps = Math.round((highest - lowest) / step);
  const every = [1, 2, 4, 5, 10, 20, 40, 50, 100].find((k) => steps / k + 1 <= MAX_TICKS) ?? 200;
  const ticks: number[] = [];
  for (let i = 0; i <= steps; i += every) ticks.push(round(lowest + i * step));
  return { from, to, ticks };
}

/**
 * An axis over the values from `lowest` to `highest` with a little room, at round ticks: the
 * smallest of 1, 2, 5, 10, 20, 50 … that needs at most 5 gaps. Values from 0 up start at 0.
 */
export function spanAxis(lowest: number, highest: number, unit?: string): Axis {
  const room = (highest - lowest) * 0.02 || 0.5;
  const low = lowest >= 0 ? Math.max(0, lowest - room) : lowest - room;
  const high = highest + room;
  const stepAt = (k: number) => [1, 2, 5][k % 3] * 10 ** Math.floor(k / 3);
  let k = 0;
  while (Math.ceil(high / stepAt(k)) - Math.floor(low / stepAt(k)) > 5) k += 1;
  const step = stepAt(k);
  const from = Math.floor(low / step) * step;
  const to = Math.ceil(high / step) * step;
  const ticks: number[] = [];
  for (let t = from; t <= to + 1e-9; t += step) ticks.push(t);
  return unit ? { from, to, ticks, unit } : { from, to, ticks };
}

/** Calendar days from the first to the last, both counted: the same day is 1. */
export function dayCount(first: string, last: string): number {
  const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
  return Math.round((day(last) - day(first)) / 86_400_000) + 1;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December'
];

/** "24 November" for "2026-11-24": a day without its year. */
export function shortDate(isoDate: string): string {
  return `${Number(isoDate.slice(8, 10))} ${MONTHS[Number(isoDate.slice(5, 7)) - 1]}`;
}

/** "November" for "2026-11". */
export function monthName(isoMonth: string): string {
  return MONTHS[Number(isoMonth.slice(5, 7)) - 1];
}
