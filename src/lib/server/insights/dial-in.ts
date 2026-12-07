// Dial-in cards (docs/SPEC.md §5): how grind moves the shot time, how steady the shot time is
// across recipes, and which shots ran out of line. They read the time, which every shot has, so they
// show from a few shots of one bag, without a score.
import {
  count,
  decimalText,
  shortDate,
  signedText,
  spanAxis,
  statText,
  stepsAxis,
  valueBins,
  type ShotRow
} from '../../domain/insights';
import {
  mean,
  pooledStandardDeviation,
  robustLine,
  standardDeviation
} from '../../domain/statistics';
import { decimalsFor, formatQuantity, fromThousandths } from '../../domain/units';
import type { InsightDefinition } from './definitions';
import type { ShotFact } from './facts';

const seconds = (f: ShotFact) => fromThousandths(f.time!);
const timed = (facts: readonly ShotFact[], beanId?: string) =>
  facts.filter((f) => f.time !== null && (beanId === undefined || f.beanId === beanId));

/** The grind line needs 3 timed shots at 2 grinds or more. */
const GRIND_MINIMUM = 3;
/** Under half a second per dial step, grind barely moves the time. */
const BARELY_SECONDS = 0.5;

export const grindTime: InsightDefinition = {
  id: 'grind-time',
  topic: 'dial-in',
  evaluate(_, { homeBean }, facts) {
    const needs = (sentence: string) => ({
      title: 'Grind and shot time',
      sentence,
      chart: null,
      basis: null
    });
    if (!homeBean) return needs('Add a bean on Home to see how grind moves its shot time.');
    // One dial scale: the shots on the grinder of the bean's latest timed shot.
    const all = timed(facts, homeBean.id);
    const grinder = all[all.length - 1]?.grinderId;
    const shots = all.filter((f) => f.grinderId === grinder);
    const grinds = new Set(shots.map((f) => f.grind));
    const xs = shots.map((f) => fromThousandths(f.grind));
    const ys = shots.map(seconds);
    const line = shots.length >= GRIND_MINIMUM ? robustLine(xs, ys) : null;
    if (!line)
      return needs(
        grinds.size < 2
          ? `Brew ${homeBean.name} at two grind settings to see how grind moves your shot time.`
          : `Brew ${count(GRIND_MINIMUM - shots.length, 'more shot')} of ${homeBean.name} to see how grind moves your shot time.`
      );

    const stepThousandths = shots[shots.length - 1].grindStep;
    const step = fromThousandths(stepThousandths);
    const stepText = formatQuantity(stepThousandths, {
      decimals: decimalsFor(stepThousandths, stepThousandths)
    });
    const perStep = Math.abs(line.slope * step);
    const barely = perStep < BARELY_SECONDS;
    return {
      title: barely
        ? 'Grind barely moves your shot time'
        : `About ${statText(perStep)} s per grind step`,
      sentence: barely
        ? `On ${homeBean.name}, your shot time stays about the same across the grinds you used.`
        : `On ${homeBean.name}, each ${stepText} ${line.slope < 0 ? 'lower' : 'higher'} on the dial ` +
          `adds about ${statText(perStep)} s.`,
      chart: {
        kind: 'scatter',
        x: { measure: 'Grind', axis: stepsAxis(Math.min(...xs), Math.max(...xs), step) },
        y: {
          measure: 'Shot time',
          unit: 's',
          axis: spanAxis(Math.min(...ys), Math.max(...ys), 's')
        },
        points: shots.map((f, i) => ({ x: xs[i], y: ys[i], shotId: f.shotId })),
        line
      },
      basis:
        `${homeBean.name} · ${count(shots.length, 'timed shot')} at ${count(grinds.size, 'grind')} · ` +
        'the line follows most shots, so one odd shot barely moves it'
    };
  }
};

/** The ratio line needs 3 shots with a balance at 2 ratios or more. */
const RATIO_MINIMUM = 3;
/** Under half a point of balance per 0.1 of ratio, the ratio barely moves the taste. */
const BARELY_POINTS = 0.5;
/** The balance scale: −10 sour, 0 balanced, +10 bitter (docs/SPEC.md §3, `shot`). */
const BALANCE_AXIS = { from: -10, to: 10, ticks: [-10, 0, 10], labels: ['Sour', '0', 'Bitter'] };

/**
 * Sour or bitter by ratio: the balance of the bean's shots against their ratio, with the robust line,
 * as grind and shot time. A longer ratio (more out per gram in) usually tastes more bitter.
 */
export const balanceRatio: InsightDefinition = {
  id: 'balance-ratio',
  topic: 'dial-in',
  evaluate(_, { homeBean }, facts) {
    const needs = (sentence: string) => ({
      title: 'Sour or bitter by ratio',
      sentence,
      chart: null,
      basis: null
    });
    const purpose = 'to see how the ratio moves sour and bitter.';
    if (!homeBean) return needs(`Add a bean on Home ${purpose}`);
    const shots = facts.filter(
      (f) => f.beanId === homeBean.id && f.balance !== null && f.ratio !== null
    );
    const ratios = new Set(shots.map((f) => f.ratio));
    const xs = shots.map((f) => fromThousandths(f.ratio!));
    const ys = shots.map((f) => f.balance!);
    const line = shots.length >= RATIO_MINIMUM && ratios.size >= 2 ? robustLine(xs, ys) : null;
    if (!line)
      return needs(
        ratios.size < 2
          ? `Taste ${homeBean.name} at two ratios ${purpose}`
          : `Taste ${count(RATIO_MINIMUM - shots.length, 'more shot')} of ${homeBean.name} ${purpose}`
      );

    const perTenth = Math.abs(line.slope * 0.1);
    const barely = perTenth < BARELY_POINTS;
    const toward = line.slope > 0 ? 'bitter' : 'sour';
    const points = statText(perTenth);
    return {
      title: barely ? 'Ratio barely moves sour or bitter' : `Longer ratios taste more ${toward}`,
      sentence: barely
        ? `On ${homeBean.name}, sour or bitter stays about the same across the ratios you used.`
        : `On ${homeBean.name}, each 0.1 longer ratio moves the taste about ${points} ` +
          `${points === '1' ? 'point' : 'points'} toward ${toward}.`,
      chart: {
        kind: 'scatter',
        // Ratios fall between tenths: the axis runs on whole tenths around them.
        x: {
          measure: 'Ratio',
          axis: stepsAxis(
            Math.floor(Math.min(...xs) * 10) / 10,
            Math.ceil(Math.max(...xs) * 10) / 10,
            0.1
          )
        },
        y: { measure: 'Balance', unit: '', axis: BALANCE_AXIS },
        points: shots.map((f, i) => ({ x: xs[i], y: ys[i], shotId: f.shotId })),
        line
      },
      basis:
        `${homeBean.name} · ${count(shots.length, 'tasted shot')} at ${count(ratios.size, 'ratio')} · ` +
        'ratio as 1 : x · the line follows most shots, so one odd shot barely moves it'
    };
  }
};

/** The shot time spread needs 5 shots on recipes brewed twice or more. */
const SPREAD_MINIMUM = 5;
/** Up to this σ a bean's shot time counts as under control (a drafted number for the card titles). */
const STEADY_SECONDS = 1.5;

export const shotTimeSpread: InsightDefinition = {
  id: 'shot-time',
  topic: 'dial-in',
  evaluate(_, { homeBean }, facts) {
    const needs = (sentence: string) => ({
      title: 'Shot time',
      sentence,
      chart: null,
      basis: null
    });
    if (!homeBean) return needs('Add a bean on Home to see how steady its shot time is.');
    const byRecipe = new Map<string, number[]>();
    for (const f of timed(facts, homeBean.id))
      byRecipe.set(f.recipeId, [...(byRecipe.get(f.recipeId) ?? []), seconds(f)]);
    const reused = [...byRecipe.values()].filter((times) => times.length >= 2);
    const shots = reused.reduce((sum, times) => sum + times.length, 0);
    if (shots < SPREAD_MINIMUM)
      return needs(
        `Brew ${count(Math.max(1, SPREAD_MINIMUM - shots), 'more shot')} of ${homeBean.name} on a ` +
          'recipe you have brewed before to see how steady your shot time is.'
      );

    // Each shot against its own recipe's average: changing the recipe is not spread.
    const deviations = reused.flatMap((times) => {
      const average = mean(times)!;
      return times.map((t) => t - average);
    });
    const sigma = pooledStandardDeviation(reused)!;
    const { bins, axis } = valueBins(deviations, {
      width: 1,
      label: (v) => `${signedText(v)} s`
    });
    return {
      title: sigma <= STEADY_SECONDS ? 'Your shot time is under control' : 'Your shot time wanders',
      sentence:
        `On ${homeBean.name}, 2 in 3 shots land within ± ${decimalText(sigma)} s of their ` +
        'recipe’s average.',
      chart: {
        kind: 'bell',
        measure: 'Shot time',
        unit: 's',
        mean: 0,
        sigma,
        n: deviations.length,
        bins,
        axis,
        about: 'shot time against each recipe’s average'
      },
      basis: [
        'Shot time against its recipe’s average',
        homeBean.name,
        `${count(shots, 'shot')} on ${count(reused.length, 'recipe')}`,
        `σ ${decimalText(sigma)} s`
      ].join(' · ')
    };
  }
};

/** A shot is out of line more than 3 σ from at least 4 shots like it; σ counts as 1 s or more. */
const LIKE_IT_MINIMUM = 4;
const OUT_OF_LINE_SIGMAS = 3;
const SIGMA_FLOOR_SECONDS = 1;
const SHOTS_LISTED = 3;

export const outOfLine: InsightDefinition = {
  id: 'out-of-line',
  topic: 'dial-in',
  evaluate(_, __, facts) {
    // Shots like it: the same bean, machine, grinder, basket and grind, a dose within 0.2 g (the
    // recipe's dose rule).
    const groups = new Map<string, ShotFact[]>();
    for (const f of timed(facts)) {
      const key = [f.beanId, f.machineId, f.grinderId, f.basketId, f.grind].join('|');
      groups.set(key, [...(groups.get(key) ?? []), f]);
    }
    let checked = 0;
    const found: { fact: ShotFact; usual: number }[] = [];
    for (const group of groups.values())
      for (const f of group) {
        const others = group
          .filter((o) => o !== f && Math.abs(o.dose - f.dose) <= 200)
          .map(seconds);
        if (others.length < LIKE_IT_MINIMUM) continue;
        checked += 1;
        const usual = mean(others)!;
        const sigma = Math.max(standardDeviation(others)!, SIGMA_FLOOR_SECONDS);
        if (Math.abs(seconds(f) - usual) > OUT_OF_LINE_SIGMAS * sigma)
          found.push({ fact: f, usual });
      }
    if (checked === 0)
      return {
        title: 'Shots out of line',
        sentence: `Brew ${LIKE_IT_MINIMUM + 1} shots of a bean at the same grind and dose to spot one that runs out of line.`,
        chart: null,
        basis: null
      };
    const rows: ShotRow[] = found
      .sort((a, b) => b.fact.brewedAt - a.fact.brewedAt)
      .slice(0, SHOTS_LISTED)
      .map(({ fact, usual }) => ({
        shotId: fact.shotId,
        label: `${fact.beanName} · ${shortDate(fact.localDay)}`,
        value: `${statText(seconds(fact))} s`,
        note: `${signedText(seconds(fact) - usual)} s on its usual ${statText(usual)} s`
      }));
    return {
      title:
        found.length === 0
          ? 'No shot ran out of line'
          : `${count(found.length, 'shot')} ran out of line`,
      sentence:
        found.length === 0
          ? 'Every shot ran close to the others of the same bean at the same grind and dose.'
          : 'Far from the other shots of the same bean at the same grind and dose. Tap one to see what was different.',
      chart: rows.length > 0 ? { kind: 'shots', rows } : null,
      basis:
        `Shot time more than ${OUT_OF_LINE_SIGMAS} standard deviations from at least ` +
        `${LIKE_IT_MINIMUM} shots like it · ${count(checked, 'shot')} checked` +
        (found.length > SHOTS_LISTED ? ` · the latest ${SHOTS_LISTED} shown` : '')
    };
  }
};
