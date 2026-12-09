// Bag cards (docs/SPEC.md §5): one bag's numbers, and how many shots each bag took to settle on
// its recipe. A bag is one bean row; a re-buy is a bag of its own.
import {
  count,
  dayCount,
  decimalText,
  ratioText,
  shortDate,
  spanAxis,
  statText,
  type StatTile,
  type ValueBar
} from '../../domain/insights';
import { mean, standardDeviation } from '../../domain/statistics';
import { fromThousandths } from '../../domain/units';
import type { InsightDefinition } from './definitions';
import type { ShotFact } from './facts';

/**
 * Shots brewed before the first shot of the recipe the bag was brewed most with (the first brewed of
 * those on a tie): how long dialling in took. A bag that kept its first recipe took 0.
 */
export function shotsToSettle(shots: readonly ShotFact[]): number {
  const counts = new Map<string, number>();
  for (const s of shots) counts.set(s.recipeId, (counts.get(s.recipeId) ?? 0) + 1);
  // Maps keep the order recipes were first brewed in, so a tie keeps the first brewed.
  const settled = [...counts].reduce((best, c) => (c[1] > best[1] ? c : best))[0];
  return shots.findIndex((s) => s.recipeId === settled);
}

const roastAge = (first: number, last: number) =>
  first === last ? count(first, 'day') : `${first}–${last} days`;

export const bagReport: InsightDefinition = {
  id: 'bag-report',
  topic: 'progress',
  evaluate(_, { reportBean }, facts) {
    const shots = reportBean ? facts.filter((f) => f.beanId === reportBean.id) : [];
    if (!reportBean || shots.length < 2)
      return {
        title: 'Your bag in numbers',
        sentence: reportBean
          ? `Brew ${count(2 - shots.length, 'more shot')} of ${reportBean.name} to see its numbers.`
          : 'Add a bean on Home to see its bag in numbers.',
        chart: null,
        basis: null
      };
    const first = shots[0];
    const last = shots[shots.length - 1];
    const days = dayCount(first.localDay, last.localDay);
    const settle = shotsToSettle(shots);
    const grams = shots.reduce((sum, s) => sum + fromThousandths(s.dose), 0);
    const times = shots.flatMap((s) => (s.time === null ? [] : [fromThousandths(s.time)]));
    const ratios = shots.flatMap((s) => (s.ratio === null ? [] : [fromThousandths(s.ratio)]));
    const scores = shots.flatMap((s) => (s.score === null ? [] : [s.score]));
    const tiles: StatTile[] = [
      { label: 'Shots', value: String(shots.length) },
      { label: 'Coffee', value: `${Math.round(grams)} g` },
      { label: 'Days', value: String(days) },
      { label: 'To dial in', value: count(settle, 'shot') },
      { label: 'Roast age', value: roastAge(first.roastAgeDays, last.roastAgeDays) }
    ];
    // The time and its spread are two numbers side by side, so neither breaks across lines.
    if (times.length >= 2)
      tiles.push(
        { label: 'Shot time', value: `${statText(mean(times)!)} s` },
        { label: '± spread', value: `${decimalText(standardDeviation(times)!)} s` }
      );
    if (ratios.length > 0) tiles.push({ label: 'Ratio', value: ratioText(mean(ratios)!) });
    if (scores.length > 0) tiles.push({ label: 'Average score', value: statText(mean(scores)!) });
    return {
      title: reportBean.finished
        ? `${reportBean.name}, the whole bag`
        : `${reportBean.name} so far`,
      sentence:
        `${count(shots.length, 'shot')} over ${count(days, 'day')}; ` +
        (settle === 0
          ? 'you kept your first recipe.'
          : `you settled on your recipe after ${count(settle, 'shot')}.`),
      chart: { kind: 'stats', tiles },
      basis: reportBean.finished
        ? `Your last finished bag · ${shortDate(first.localDay)} to ${shortDate(last.localDay)}`
        : 'The bean on Home · no bag finished yet'
    };
  }
};

/** A bag counts from 3 shots; the card compares 2 bags or more. */
const BAG_MINIMUM = 3;
const BAGS_NEEDED = 2;
const BAGS_SHOWN = 6;
/** Half a shot either way is "about the same". */
const CLEAR_SHOTS = 0.5;

export const dialInSpeed: InsightDefinition = {
  id: 'dial-in-speed',
  topic: 'progress',
  evaluate(_, __, facts) {
    const bags = new Map<string, ShotFact[]>();
    for (const f of facts) bags.set(f.beanId, [...(bags.get(f.beanId) ?? []), f]);
    const counted = [...bags.values()].filter((shots) => shots.length >= BAG_MINIMUM);
    if (counted.length < BAGS_NEEDED)
      return {
        title: 'Dial-in speed',
        sentence: `Brew ${BAG_MINIMUM} shots each from two bags to see how fast you dial in.`,
        chart: null,
        basis: null
      };
    // Re-buys share a name: a second bag of it reads "Crema (2)", as Home's Consistency does.
    const seen = new Map<string, number>();
    const shown = counted.slice(-BAGS_SHOWN).map((shots) => {
      const bean = shots[shots.length - 1].beanName;
      const nth = (seen.get(bean) ?? 0) + 1;
      seen.set(bean, nth);
      return {
        name: nth === 1 ? bean : `${bean} (${nth})`,
        shots: shots.length,
        settle: shotsToSettle(shots)
      };
    });
    const rows: ValueBar[] = shown.map((b) => ({
      label: b.name,
      value: b.settle,
      right: String(b.settle),
      tip: `${b.name}: ${count(b.settle, 'shot')} to dial in, of ${count(b.shots, 'shot')}`,
      top: false
    }));
    const latest = shown[shown.length - 1];
    const before = mean(shown.slice(0, -1).map((b) => b.settle))!;
    const change = latest.settle - before;
    return {
      title:
        change < -CLEAR_SHOTS
          ? 'You dial in faster'
          : change > CLEAR_SHOTS
            ? 'Your last bag took longer to dial in'
            : 'You dial in at a steady pace',
      sentence:
        `${latest.name} settled on its recipe after ${count(latest.settle, 'shot')}, against ` +
        `${statText(before)} on average for the bags before.`,
      chart: {
        kind: 'bars',
        measure: 'Shots to dial in',
        rows,
        axis: spanAxis(0, Math.max(...rows.map((r) => r.value)))
      },
      basis:
        'Shots before the recipe a bag was brewed most with · oldest bag first · ' +
        `bags with ${BAG_MINIMUM} shots or more`
    };
  }
};
