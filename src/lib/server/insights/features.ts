// A machine feature on and off (docs/SPEC.md §5): the score with a switchable feature on against
// off, counting only beans brewed both ways, so the bean is held constant.
import {
  careText,
  CLEAR_POINTS,
  count,
  listText,
  scoreAxis,
  statText,
  type DotRow
} from '../../domain/insights';
import { mean, standardDeviation } from '../../domain/statistics';
import { GROUP_MINIMUM, type InsightDefinition } from './definitions';
import type { ShotFact } from './facts';

type Comparison = {
  key: string;
  label: string;
  on: number[];
  off: number[];
  /** The beans brewed both ways, by name. */
  beans: string[];
};

/** Every switchable feature some bean was brewed with both on and off, with those beans' scores, bean held constant. */
function comparisons(facts: readonly ShotFact[]): Comparison[] {
  const byFeature = new Map<string, { label: string; beans: Map<string, ShotFact[]> }>();
  for (const f of facts) {
    if (f.score === null) continue;
    for (const [key, feature] of Object.entries(f.setup.features)) {
      const entry = byFeature.get(key) ?? { label: feature.label, beans: new Map() };
      // The latest shot names the feature, as it is called now.
      entry.label = feature.label;
      entry.beans.set(f.beanId, [...(entry.beans.get(f.beanId) ?? []), f]);
      byFeature.set(key, entry);
    }
  }
  return [...byFeature].flatMap(([key, { label, beans }]) => {
    const both = [...beans.values()].filter(
      (shots) =>
        shots.some((s) => s.setup.features[key].on) && shots.some((s) => !s.setup.features[key].on)
    );
    if (both.length === 0) return [];
    // Hold the bean constant: each score is moved by its bean's level (the middle of its on and off
    // averages) to the level of all these shots, so a good bean brewed mostly one way does not make
    // that way look better.
    const level = mean(both.flat().map((s) => s.score!))!;
    const on: number[] = [];
    const off: number[] = [];
    for (const shots of both) {
      const isOn = (s: ShotFact) => s.setup.features[key].on;
      const middle =
        (mean(shots.filter(isOn).map((s) => s.score!))! +
          mean(shots.filter((s) => !isOn(s)).map((s) => s.score!))!) /
        2;
      for (const s of shots) (isOn(s) ? on : off).push(s.score! - middle + level);
    }
    return [{ key, label, on, off, beans: both.map((b) => b[b.length - 1].beanName) }];
  });
}

const fewer = (c: Comparison) => Math.min(c.on.length, c.off.length);

export const featureOnOff: InsightDefinition = {
  id: 'feature-on-off',
  topic: 'comparisons',
  evaluate(_, __, facts) {
    const all = comparisons(facts).sort((a, b) => fewer(b) - fewer(a));
    const ready = all.find((c) => fewer(c) >= GROUP_MINIMUM);
    if (!ready) {
      const next = all[0];
      const short = next && (next.on.length < next.off.length ? 'on' : 'off');
      return {
        title: 'Machine features',
        sentence: next
          ? `Brew ${count(GROUP_MINIMUM - fewer(next), 'more rated shot')} with ${next.label} switched ${short}, ` +
            `on a bean you also brew with it switched ${short === 'on' ? 'off' : 'on'}, to compare.`
          : `Rate ${GROUP_MINIMUM} shots each with a machine feature on and off, on the same bean, to compare.`,
        chart: null,
        basis: null
      };
    }
    const row = (label: string, values: number[]): DotRow => ({
      label,
      n: values.length,
      mean: mean(values)!,
      sigma: standardDeviation(values)!,
      top: false
    });
    const on = row('On', ready.on);
    const off = row('Off', ready.off);
    const rows = [on, off].sort((a, b) => b.mean - a.mean);
    const clear = rows[0].mean - rows[1].mean > CLEAR_POINTS;
    rows[0].top = clear;
    return {
      title: clear
        ? `Your shots score higher with ${ready.label} switched ${rows[0].label.toLowerCase()}`
        : `${ready.label} makes no clear difference`,
      sentence: `Same beans, brewed both ways: ${statText(on.mean)} on against ${statText(off.mean)} off.`,
      chart: {
        kind: 'mean-sigma',
        measure: 'Score',
        rows,
        axis: scoreAxis(Math.min(...rows.map((r) => r.mean - r.sigma)))
      },
      basis: [
        `${ready.label} · ${listText(ready.beans)} only, each bean’s own level taken out · average score ± 1 standard deviation`,
        careText(rows)
      ]
        .filter((p) => p !== null)
        .join(' · ')
    };
  }
};
