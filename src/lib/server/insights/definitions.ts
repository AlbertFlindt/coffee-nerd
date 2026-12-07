// Insight definitions (docs/SPEC.md §5): each card is a query, a chart, the data it needs
// and its wording for every outcome. A new insight is a new entry here.
import {
  careText,
  CLEAR_POINTS,
  count,
  scoreAxis,
  sigmaAxis,
  statText,
  timeAxis,
  weeklyAxis,
  type BarRow,
  type BoxRow,
  type DotRow,
  type InsightCard,
  type Topic,
  type WeekPoint
} from '../../domain/insights';
import {
  mean,
  pooledStandardDeviation,
  quartiles,
  range,
  standardDeviation
} from '../../domain/statistics';
import type { ShotFact } from './facts';
import { runQuery, type InsightQuery, type QueryGroup } from './query';
import type { DimensionContext } from './registry';
import { bagReport, dialInSpeed } from './bags';
import { balanceRatio, grindTime, outOfLine, shotTimeSpread } from './dial-in';
import { holderKind, type BrewMethod } from '../../domain/method';
import { FAMILIES } from '../../domain/tags';
import { featureOnOff } from './features';
import { brewingHours, coffeePerMonth, flowSpread, ratioSpread } from './numbers';

/** What cards need beyond the shots: the weeks to draw and the bean on Home with its best recipe. */
export type InsightContext = {
  /** The Mondays of the last 12 weeks, oldest first, ending with this week. */
  weeks: string[];
  /** Today in the user's time zone, "2026-12-02". */
  today: string;
  /** The bean on Home; null when there is none. */
  homeBean: { id: string; name: string } | null;
  /** The bag the bag card reads: the last finished one, else the bean on Home; null without either. */
  reportBean: { id: string; name: string; finished: boolean } | null;
  /** The brew method whose shots the cards read (docs/SPEC.md §4.9). */
  method: BrewMethod;
};

/**
 * A card: its query, and what it shows from the query's groups. Cards about single shots (a scatter,
 * a list of shots) read the facts themselves and need no query.
 */
export type InsightDefinition = {
  id: string;
  topic: Topic;
  /** The brew methods the card is for; every method when left out. */
  methods?: readonly BrewMethod[];
  query?: InsightQuery | ((context: InsightContext) => InsightQuery);
  evaluate: (
    groups: QueryGroup[],
    context: InsightContext,
    facts: readonly ShotFact[]
  ) => Omit<InsightCard, 'id' | 'topic'>;
};

/** Score by process and by origin need 2 groups with 5 rated shots each. */
export const GROUP_MINIMUM = 5;
export const GROUPS_NEEDED = 2;
/** A σ within 0.2 (seconds for routines, points for beans) is "no clear difference". */
export const CLEAR_SIGMA = 0.2;

/** "Naturals are your thing": a process as people say it about their coffees. */
const PROCESS_PLURAL: Record<string, string> = {
  Natural: 'Naturals',
  Washed: 'Washed coffees',
  Honey: 'Honey coffees',
  Anaerobic: 'Anaerobic coffees',
  Other: 'Other processes'
};

/**
 * What a card says while it lacks data: with one group ready, how many more rated shots
 * the next group needs, else that two groups are needed. `shots(n, group)` words "3 more washed shots".
 */
function missing(
  groups: QueryGroup[],
  {
    kinds,
    another,
    shots
  }: { kinds: string; another: string; shots: (n: number, label: string) => string }
): string {
  const ready = qualifying(groups);
  if (ready.length === 0) return `Rate ${GROUP_MINIMUM} shots each from two ${kinds} to compare.`;
  const next = groups
    .filter((g) => g.values.length < GROUP_MINIMUM)
    .sort((a, b) => b.values.length - a.values.length)[0];
  if (!next) return `Rate ${GROUP_MINIMUM} shots ${another} to compare.`;
  return `Rate ${shots(GROUP_MINIMUM - next.values.length, next.label)} to compare.`;
}

const qualifying = (groups: QueryGroup[]) => groups.filter((g) => g.values.length >= GROUP_MINIMUM);

const scoreByProcess: InsightDefinition = {
  id: 'score-by-process',
  topic: 'like',
  query: { measure: 'score', groupBy: 'process' },
  evaluate(groups) {
    const shown = qualifying(groups);
    if (shown.length < GROUPS_NEEDED)
      return {
        title: 'Score by bean process',
        sentence: missing(groups, {
          kinds: 'bean processes',
          another: 'of another bean process',
          shots: (n, label) => `${n} more ${label.toLowerCase()} ${n === 1 ? 'shot' : 'shots'}`
        }),
        chart: null,
        basis: null
      };
    // Highest median first; on a tie, the higher average, then the more shots.
    const rows: BoxRow[] = shown
      .map((g) => ({
        row: {
          label: g.label,
          n: g.values.length,
          ...quartiles(g.values)!,
          ...range(g.values)!
        },
        average: mean(g.values)!
      }))
      .sort((a, b) => b.row.median - a.row.median || b.average - a.average || b.row.n - a.row.n)
      .map((r) => r.row);
    const [top, second] = rows;
    const bottom = rows[rows.length - 1];
    const plural = (label: string) => PROCESS_PLURAL[label] ?? `${label} coffees`;
    // Spread is the full range, the whiskers (screen 23: washed 4–9 spreads wider than natural 6–10).
    const spread = (r: BoxRow) => r.max - r.min;
    const clear = top.median - second.median > CLEAR_POINTS;
    return {
      title: clear ? `${plural(top.label)} are your thing` : 'No clear favorite bean process',
      sentence: clear
        ? `Half of your ${top.label.toLowerCase()} shots score ${statText(top.median)} or more. ` +
          `${plural(bottom.label)} ${spread(bottom) > spread(top) ? 'spread wider and sit lower' : 'sit lower'}.`
        : `Your bean processes score about the same: their medians are within half a point.`,
      chart: { kind: 'box', measure: 'Score', rows, axis: scoreAxis() },
      basis: [
        'Score by bean process · box = middle 50% · amber line = median · whiskers = full range',
        careText(rows)
      ]
        .filter((p) => p !== null)
        .join(' · ')
    };
  }
};

/**
 * Average score ± σ per group (origin, roaster, grinder, basket): the top group leads when it
 * averages more than half a point above the next. `from` names a group in a sentence ("coffees
 * from Ethiopia"); `words` names the kind of group, which can depend on the brew method.
 */
function scoreByGroup({
  id,
  topic,
  methods,
  groupBy,
  words,
  from
}: {
  id: string;
  topic: Topic;
  methods?: readonly BrewMethod[];
  groupBy: 'country' | 'roaster' | 'grinder' | 'basket';
  words: (context: InsightContext) => { kind: string; kinds: string };
  from: (label: string) => string;
}): InsightDefinition {
  return {
    id,
    topic,
    methods,
    query: { measure: 'score', groupBy },
    evaluate(groups, context) {
      const { kind, kinds } = words(context);
      const shown = qualifying(groups);
      if (shown.length < GROUPS_NEEDED)
        return {
          title: `Score by ${kind}`,
          sentence: missing(groups, {
            kinds,
            another: `from another ${kind}`,
            shots: (n, label) => `${count(n, 'more shot')} from ${label}`
          }),
          chart: null,
          basis: null
        };
      const rows = meanSigmaRows(shown);
      const [top, second] = rows;
      const clear = top.top;
      const tightest = rows.every((r) => r.sigma >= top.sigma);
      const shots = rows.reduce((sum, r) => sum + r.n, 0);
      return {
        title: clear ? `${top.label} leads your ${kinds}` : `No clear favorite ${kind}`,
        sentence: clear
          ? tightest
            ? `Highest average, and the tightest spread: you rarely miss with ${from(top.label)}.`
            : `Highest average: ${statText(top.mean)} against ${statText(second.mean)} for ${second.label}.`
          : `Your top ${kinds} average within half a point of each other.`,
        chart: {
          kind: 'mean-sigma',
          measure: 'Score',
          rows,
          axis: scoreAxis(Math.min(...rows.map((r) => r.mean - r.sigma)))
        },
        basis: [
          `Average score ± 1 standard deviation · ${count(shots, 'rated shot')}`,
          careText(rows)
        ]
          .filter((p) => p !== null)
          .join(' · ')
      };
    }
  };
}

/**
 * Average ± σ rows, highest average first (more shots first on a tie); the top row is marked (amber)
 * only when it averages more than half a point above the next.
 */
function meanSigmaRows(groups: readonly { label: string; values: number[] }[]): DotRow[] {
  const rows: DotRow[] = groups
    .map((g) => ({
      label: g.label,
      n: g.values.length,
      mean: mean(g.values)!,
      sigma: standardDeviation(g.values)!,
      top: false
    }))
    .sort((a, b) => b.mean - a.mean || b.n - a.n);
  rows[0].top = rows[0].mean - rows[1].mean > CLEAR_POINTS;
  return rows;
}

const scoreByOrigin = scoreByGroup({
  id: 'score-by-origin',
  topic: 'like',
  groupBy: 'country',
  words: () => ({ kind: 'origin', kinds: 'origins' }),
  from: (label) => `coffees from ${label}`
});

const scoreByRoaster = scoreByGroup({
  id: 'score-by-roaster',
  topic: 'like',
  groupBy: 'roaster',
  words: () => ({ kind: 'roaster', kinds: 'roasters' }),
  from: (label) => label
});

const scoreByGrinder = scoreByGroup({
  id: 'score-by-grinder',
  topic: 'comparisons',
  groupBy: 'grinder',
  words: () => ({ kind: 'grinder', kinds: 'grinders' }),
  from: (label) => `the ${label}`
});

/** A pour over's filter sits where espresso's basket does; a cold brew has neither (§4.9). */
const scoreByBasket = scoreByGroup({
  id: 'score-by-basket',
  topic: 'comparisons',
  methods: ['espresso', 'pour_over'],
  groupBy: 'basket',
  words: ({ method }) =>
    holderKind(method) === 'filter'
      ? { kind: 'filter', kinds: 'filters' }
      : { kind: 'basket', kinds: 'baskets' },
  from: (label) => label
});

/** Score by flavor family: the rated shots with a note of each family; a shot counts in each of its families. */
const scoreByFamily: InsightDefinition = {
  id: 'score-by-family',
  topic: 'like',
  evaluate(_, __, facts) {
    const groups = FAMILIES.map(({ family, label }) => ({
      label,
      values: facts
        .filter((f) => f.score !== null && f.families.includes(family))
        .map((f) => f.score!)
    })).filter((g) => g.values.length > 0);
    const shown = groups.filter((g) => g.values.length >= GROUP_MINIMUM);
    if (shown.length < GROUPS_NEEDED)
      return {
        title: 'Score by flavor family',
        sentence:
          shown.length === 0
            ? `Rate ${GROUP_MINIMUM} shots each with notes from two flavor families to compare.`
            : `Rate ${GROUP_MINIMUM} shots with notes from another flavor family to compare.`,
        chart: null,
        basis: null
      };
    const rows = meanSigmaRows(shown);
    const [top, second] = rows;
    return {
      title: top.top ? `${top.label} shots score highest` : 'No clear favorite flavor family',
      sentence: top.top
        ? `Shots with ${top.label.toLowerCase()} notes average ${statText(top.mean)} against ` +
          `${statText(second.mean)} for ${second.label.toLowerCase()}.`
        : 'Your flavor families score within half a point of each other.',
      chart: {
        kind: 'mean-sigma',
        measure: 'Score',
        rows,
        axis: scoreAxis(Math.min(...rows.map((r) => r.mean - r.sigma)))
      },
      basis: [
        'Average score ± 1 standard deviation · a shot with notes of two families counts in both',
        careText(rows)
      ]
        .filter((p) => p !== null)
        .join(' · ')
    };
  }
};

/** The weekly line needs 4 weeks with 2 rated shots each; a thinner week is a gap. */
const WEEKS_NEEDED = 4;
const WEEK_MINIMUM = 2;

const weeklyScore: InsightDefinition = {
  id: 'weekly-score',
  topic: 'progress',
  query: { measure: 'score', groupBy: 'week', filters: { ratedOnly: true } },
  evaluate(groups, { weeks }) {
    const byWeek = new Map(groups.map((g) => [g.key, g.values]));
    const points: WeekPoint[] = weeks.map((week) => {
      const values = byWeek.get(week) ?? [];
      if (values.length < WEEK_MINIMUM) return { week, stats: null };
      return {
        week,
        stats: { mean: mean(values)!, sigma: standardDeviation(values)!, n: values.length }
      };
    });
    const drawn = points.flatMap((p, i) => (p.stats ? [{ i, ...p.stats }] : []));
    if (drawn.length < WEEKS_NEEDED) {
      const more = WEEKS_NEEDED - drawn.length;
      return {
        title: 'Weekly average score',
        sentence: `Rate ${WEEK_MINIMUM} shots a week for ${count(more, 'more week')} to see your progress.`,
        chart: null,
        basis: null
      };
    }
    const first = drawn[0];
    const last = drawn[drawn.length - 1];
    const span = last.i - first.i + 1;
    const change = last.mean - first.mean;
    const up = change > CLEAR_POINTS;
    const down = change < -CLEAR_POINTS;
    const steadier = last.sigma < first.sigma - CLEAR_SIGMA;
    const wider = last.sigma > first.sigma + CLEAR_SIGMA;
    const points_ = (v: number) => `${statText(v)} ${statText(v) === '1' ? 'point' : 'points'}`;
    const level = up
      ? `Up ${points_(change)} in ${span} weeks`
      : down
        ? `Down ${points_(-change)} in ${span} weeks`
        : `About the same score over ${span} weeks`;
    const sigmas = `σ went from ${statText(first.sigma)} to ${statText(last.sigma)}`;
    const spread = steadier
      ? `, and your spread ${last.sigma <= first.sigma / 2 ? 'halved' : 'narrowed'}: ${sigmas}.`
      : wider
        ? `, and your spread widened: ${sigmas}.`
        : `, and your spread stayed about the same.`;
    return {
      title: up
        ? steadier
          ? 'Better and steadier'
          : 'Getting better'
        : down
          ? 'Scores are slipping'
          : steadier
            ? 'Steadier, not higher'
            : 'Holding steady',
      sentence: level + spread,
      chart: {
        kind: 'weekly',
        measure: 'Score',
        points,
        axis: weeklyAxis(Math.min(...drawn.map((p) => p.mean - p.sigma))),
        first: `${weeks.length - 1} weeks ago`,
        last: 'This week'
      },
      basis: 'Weekly average score · shaded band = ± 1 standard deviation'
    };
  }
};

/** "Daily routine", "Light roast routine": a routine's name as said in a sentence. */
const routineName = (name: string) => (/routine$/i.test(name) ? name : `${name} routine`);

const routineTime: InsightDefinition = {
  id: 'routine-time',
  topic: 'comparisons',
  query: ({ homeBean }) => ({
    measure: 'time',
    groupBy: 'routine',
    filters: { beanId: homeBean?.id ?? '' },
    holdConstant: 'recipe-apart-from-routine'
  }),
  evaluate(groups, { homeBean }) {
    // Only recipes brewed with more than one of the compared routines hold everything else
    // equal. A routine with too few such shots drops out, which can leave others with too few:
    // repeat until the routines compared stay the same. The first round says what is missing.
    const comparedAmong = (active: ReadonlySet<string>) => {
      const routinesPer = new Map<string, number>();
      for (const g of groups)
        if (active.has(g.key))
          for (const key of g.heldKeys) routinesPer.set(key, (routinesPer.get(key) ?? 0) + 1);
      return groups.map((g) => {
        const strata = g.held.filter((_, i) => {
          const routines = routinesPer.get(g.heldKeys[i]) ?? 0;
          return (active.has(g.key) ? routines - 1 : routines) > 0;
        });
        return { key: g.key, label: g.label, strata, values: strata.flat() };
      });
    };
    const compared = comparedAmong(new Set(groups.map((g) => g.key)));
    let ready = compared.filter((g) => g.values.length >= GROUP_MINIMUM);
    for (;;) {
      const again = comparedAmong(new Set(ready.map((g) => g.key))).filter(
        (g) => ready.some((r) => r.key === g.key) && g.values.length >= GROUP_MINIMUM
      );
      const settled = again.length === ready.length;
      ready = again;
      if (settled) break;
    }
    if (!homeBean || ready.length < GROUPS_NEEDED) {
      const next = compared
        .filter((g) => g.values.length < GROUP_MINIMUM)
        .sort((a, b) => b.values.length - a.values.length)[0];
      const need = GROUP_MINIMUM - (next?.values.length ?? 0);
      return {
        title: 'Shot time by routine',
        sentence: !homeBean
          ? 'Add a bean on Home to compare your routines on it.'
          : compared.every((g) => g.values.length < GROUP_MINIMUM)
            ? `Brew ${GROUP_MINIMUM} shots of ${homeBean.name} with each of two routines, the rest of the recipe the same, to compare.`
            : `Brew ${count(need, 'more shot')} of ${homeBean.name} with another routine, the rest of the recipe the same, to compare.`,
        chart: null,
        basis: null
      };
    }
    const rows: DotRow[] = ready
      .map((g) => ({
        label: g.label,
        n: g.values.length,
        mean: mean(g.values)!,
        sigma: pooledStandardDeviation(g.strata)!,
        top: false
      }))
      .sort((a, b) => a.sigma - b.sigma || b.n - a.n);
    const [top, second] = rows;
    const clear = second.sigma - top.sigma > CLEAR_SIGMA;
    top.top = clear;
    return {
      title: clear
        ? `${routineName(top.label)} is ${rows.length === 2 ? 'more' : 'the most'} repeatable`
        : 'No clear difference between routines',
      sentence: clear
        ? `Same bean, same recipe: your shot time wanders less with the ${routineName(top.label)}.`
        : 'Same bean, same recipe: your shot time wanders about as much with each routine.',
      chart: {
        kind: 'mean-sigma',
        measure: 'Shot time',
        unit: 's',
        rows,
        axis: timeAxis(
          Math.min(...rows.map((r) => r.mean - r.sigma)),
          Math.max(...rows.map((r) => r.mean + r.sigma))
        )
      },
      basis: [`${homeBean.name} only · average shot time ± 1 standard deviation`, careText(rows)]
        .filter((p) => p !== null)
        .join(' · ')
    };
  }
};

/** Screen 25 draws the four steadiest beans. */
const BEANS_SHOWN = 4;

const consistentBeans: InsightDefinition = {
  id: 'consistent-beans',
  topic: 'comparisons',
  query: {
    measure: 'score',
    groupBy: 'bean',
    filters: { ratedOnly: true, reusedRecipesOnly: true },
    holdConstant: 'recipe'
  },
  evaluate(groups) {
    const scored = groups
      .map((g) => ({ label: g.label, n: g.values.length, sigma: pooledStandardDeviation(g.held) }))
      .filter((g) => g.n >= GROUP_MINIMUM && g.sigma !== null);
    if (scored.length < GROUPS_NEEDED) {
      const next = groups
        .filter((g) => g.values.length < GROUP_MINIMUM)
        .sort((a, b) => b.values.length - a.values.length)[0];
      return {
        title: 'Most consistent beans',
        sentence:
          scored.length === 0 || !next
            ? `Rate ${GROUP_MINIMUM} shots each of two beans on recipes you reuse to compare.`
            : `Rate ${count(GROUP_MINIMUM - next.values.length, 'more shot')} of ${next.label} on a recipe you reuse to compare.`,
        chart: null,
        basis: null
      };
    }
    const rows: BarRow[] = scored
      .map((g) => ({ label: g.label, n: g.n, sigma: g.sigma!, top: false }))
      .sort((a, b) => a.sigma - b.sigma || b.n - a.n)
      .slice(0, BEANS_SHOWN);
    const [top, second] = rows;
    const clear = second.sigma - top.sigma > CLEAR_SIGMA;
    top.top = clear;
    return {
      title: clear ? 'Most consistent beans' : 'No bean is clearly steadier',
      sentence: clear
        ? 'Lower is steadier. Spread of scores once you found a recipe you reused.'
        : 'Lower is steadier. Your steadiest beans are within 0.2 points of each other.',
      chart: {
        kind: 'sigma-bars',
        measure: 'Score',
        rows,
        axis: sigmaAxis(Math.max(...rows.map((r) => r.sigma)))
      },
      basis: ['Standard deviation of score · reused recipes only', careText(rows)]
        .filter((p) => p !== null)
        .join(' · ')
    };
  }
};

export const INSIGHTS: readonly InsightDefinition[] = [
  scoreByProcess,
  scoreByOrigin,
  scoreByRoaster,
  scoreByFamily,
  weeklyScore,
  bagReport,
  dialInSpeed,
  grindTime,
  balanceRatio,
  shotTimeSpread,
  outOfLine,
  routineTime,
  featureOnOff,
  consistentBeans,
  scoreByGrinder,
  scoreByBasket,
  ratioSpread,
  flowSpread,
  brewingHours,
  coffeePerMonth
];

/** Every card, in the order of the registry above, from the account's shot facts. */
export function evaluateInsights(
  facts: readonly ShotFact[],
  dimensions: DimensionContext,
  context: InsightContext,
  definitions: readonly InsightDefinition[] = INSIGHTS
): InsightCard[] {
  return definitions
    .filter((d) => d.methods === undefined || d.methods.includes(context.method))
    .map((d) => {
      const query = typeof d.query === 'function' ? d.query(context) : d.query;
      return {
        id: d.id,
        topic: d.topic,
        ...d.evaluate(query ? runQuery(facts, query, dimensions) : [], context, facts)
      };
    });
}
