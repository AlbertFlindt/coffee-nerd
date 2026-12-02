// Numbers cards (docs/SPEC.md §5): your ratio and flow as distributions, when you brew, and how
// much coffee goes through the grinder. Every shot counts, rated or not.
import {
  count,
  dayCount,
  decimalText,
  monthName,
  spanAxis,
  statText,
  valueBins,
  type ValueBar
} from '../../domain/insights';
import { mean, standardDeviation } from '../../domain/statistics';
import { fromThousandths } from '../../domain/units';
import type { InsightDefinition } from './definitions';

/** A distribution needs 5 shots. */
const SPREAD_MINIMUM = 5;

/** A bell card over one number per shot: the distribution, its average and where 2 in 3 shots land. */
function spread({
  id,
  measure,
  unit,
  width,
  value,
  title,
  between,
  basis,
  missing
}: {
  id: string;
  measure: string;
  unit: string;
  width: number;
  value: (fact: Parameters<InsightDefinition['evaluate']>[2][number]) => number | null;
  title: (average: string) => string;
  between: (low: string, high: string) => string;
  basis: string;
  missing: string;
}): InsightDefinition {
  return {
    id,
    topic: 'numbers',
    evaluate(_, __, facts) {
      const values = facts.flatMap((f) => {
        const v = value(f);
        return v === null ? [] : [v];
      });
      if (values.length < SPREAD_MINIMUM)
        return {
          title: measure,
          sentence: `Brew ${count(SPREAD_MINIMUM - values.length, 'more shot')} ${missing}`,
          chart: null,
          basis: null
        };
      const mu = mean(values)!;
      const sigma = standardDeviation(values)!;
      const { bins, axis } = valueBins(values, { width, label: (v) => decimalText(v) });
      return {
        title: title(decimalText(mu)),
        sentence: `2 in 3 shots land ${between(decimalText(mu - sigma), decimalText(mu + sigma))}.`,
        chart: {
          kind: 'bell',
          measure,
          unit,
          mean: mu,
          sigma,
          n: values.length,
          bins,
          axis: { ...axis, unit: unit || undefined }
        },
        basis: `${basis} · ${count(values.length, 'shot')} · σ ${decimalText(sigma)}${unit ? ` ${unit}` : ''}`
      };
    }
  };
}

export const ratioSpread = spread({
  id: 'ratio',
  measure: 'Ratio',
  unit: '',
  width: 0.1,
  value: (f) => (f.ratio === null ? null : fromThousandths(f.ratio)),
  title: (average) => `Your ratio is 1 : ${average}`,
  between: (low, high) => `between 1 : ${low} and 1 : ${high}`,
  basis: 'Yield per gram of dose',
  missing: 'with a yield to see your ratio.'
});

export const flowSpread = spread({
  id: 'flow',
  measure: 'Flow',
  unit: 'g/s',
  width: 0.1,
  value: (f) => (f.yield === null || f.time === null || f.time <= 0 ? null : f.yield / f.time),
  title: (average) => `Your shots flow at ${average} g/s`,
  between: (low, high) => `between ${low} and ${high} g/s`,
  basis: 'Yield per second of shot time',
  missing: 'with a yield and a time to see how fast your shots flow.'
});

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** Monday 0 … Sunday 6 for a calendar date. */
const weekday = (isoDate: string) => (new Date(`${isoDate}T00:00:00Z`).getUTCDay() + 6) % 7;
const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

export const brewingHours: InsightDefinition = {
  id: 'brewing-hours',
  topic: 'numbers',
  evaluate(_, __, facts) {
    if (facts.length < SPREAD_MINIMUM)
      return {
        title: 'When you brew',
        sentence: `Brew ${count(SPREAD_MINIMUM - facts.length, 'more shot')} to see when you brew.`,
        chart: null,
        basis: null
      };
    const first = Math.min(...facts.map((f) => f.localHour));
    const last = Math.max(...facts.map((f) => f.localHour));
    const hours = Array.from({ length: last - first + 1 }, (_, i) => first + i);
    const counts = WEEKDAYS.map(() => hours.map(() => 0));
    const perHour = hours.map(() => 0);
    const perDay = WEEKDAYS.map(() => 0);
    for (const f of facts) {
      const day = weekday(f.localDay);
      counts[day][f.localHour - first] += 1;
      perHour[f.localHour - first] += 1;
      perDay[day] += 1;
    }
    // The busiest hour and day; on a tie the earlier one.
    const peak = perHour.indexOf(Math.max(...perHour));
    const busiest = perDay.indexOf(Math.max(...perDay));
    const share = Math.round((perHour[peak] / facts.length) * 100);
    return {
      title: `Your coffee hour is ${clock(hours[peak])}`,
      sentence:
        `${share}% of your shots are brewed between ${clock(hours[peak])} and ` +
        `${clock((hours[peak] + 1) % 24)}; ${WEEKDAYS[busiest]} is your busiest day.`,
      chart: { kind: 'heatmap', rows: WEEKDAYS, hours, counts },
      basis: `Shots per weekday and hour · ${count(facts.length, 'shot')} · darker = more`
    };
  }
};

/** The months drawn: this month and the 5 before, from the first month with a shot. */
const MONTHS_SHOWN = 6;
/** "The last 30 days" ends today. */
const RECENT_DAYS = 30;

export const coffeePerMonth: InsightDefinition = {
  id: 'coffee-per-month',
  topic: 'numbers',
  evaluate(_, { today }, facts) {
    if (facts.length === 0)
      return {
        title: 'Coffee per month',
        sentence: 'Brew a shot to start counting the coffee you go through.',
        chart: null,
        basis: null
      };
    const thisMonth = today.slice(0, 7);
    const months: string[] = [];
    for (let i = MONTHS_SHOWN - 1; i >= 0; i--) {
      const date = new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - i, 1));
      months.push(date.toISOString().slice(0, 7));
    }
    const firstMonth = facts[0].localDay.slice(0, 7);
    const shown = months.filter((m) => m >= firstMonth);
    const grams = (m: string) =>
      facts
        .filter((f) => f.localDay.startsWith(m))
        .reduce((sum, f) => sum + fromThousandths(f.dose), 0);
    const rows: ValueBar[] = shown.map((m) => {
      const g = Math.round(grams(m));
      const shots = facts.filter((f) => f.localDay.startsWith(m)).length;
      return {
        label: m === thisMonth ? `${monthName(m)} so far` : monthName(m),
        value: g,
        right: `${g} g`,
        tip: `${monthName(m)}: ${g} g in ${count(shots, 'shot')}`,
        top: false
      };
    });
    const recent = facts.filter((f) => dayCount(f.localDay, today) <= RECENT_DAYS);
    const recentGrams = Math.round(recent.reduce((sum, f) => sum + fromThousandths(f.dose), 0));
    const total = Math.round(facts.reduce((sum, f) => sum + fromThousandths(f.dose), 0));
    const kilos = total >= 1000 ? `${decimalText(total / 1000)} kg` : `${total} g`;
    return {
      title: `${recentGrams} g of coffee in 30 days`,
      sentence:
        `${count(recent.length, 'shot')}, about ${statText(recent.length / RECENT_DAYS)} a day. ` +
        `${kilos} in all since ${monthName(firstMonth)}.`,
      chart: {
        kind: 'bars',
        measure: 'Coffee',
        rows,
        axis: { ...spanAxis(0, Math.max(...rows.map((r) => r.value))), unit: 'g' }
      },
      basis: 'Grams of ground coffee per month · every shot’s dose'
    };
  }
};
