// The Journal and the shot detail: days, times and the short texts on a shot's row.
import { DEFAULT_METHOD, METHOD_LABEL, type BrewValues } from './method';
import { localDate, roastAgeDays } from './bean';
import { dateTimeFormat } from './intl';
import { sameDose } from './fingerprint';
import { mean, standardDeviation } from './statistics';
import { tasteWords } from './taste';
import { decimalsFor, formatQuantity, type Thousandths } from './units';

/** "Today", "Yesterday", then "Tue 13 Oct"; a date in another year names the year. */
export function dayLabel(brewedAt: number, now: number, timeZone: string): string {
  const day = dayNumber(localDate(brewedAt, timeZone));
  const today = dayNumber(localDate(now, timeZone));
  if (day === today) return 'Today';
  if (day === today - 1) return 'Yesterday';
  const sameYear =
    localDate(brewedAt, timeZone).slice(0, 4) === localDate(now, timeZone).slice(0, 4);
  return dateTimeFormat('en-GB', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(sameYear ? {} : { year: 'numeric' })
  })
    .format(brewedAt)
    .replace(',', '');
}

/** "07:42": a 24-hour clock in the user's time zone. */
export function clockTime(brewedAt: number, timeZone: string): string {
  return dateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(brewedAt);
}

/** Shots in the order given (newest first), one group per calendar day. */
export function groupByDay<T extends { brewedAt: number }>(
  shots: readonly T[],
  now: number,
  timeZone: string
): { label: string; shots: T[] }[] {
  const groups: { day: string; label: string; shots: T[] }[] = [];
  for (const shot of shots) {
    const day = localDate(shot.brewedAt, timeZone);
    const last = groups.at(-1);
    if (last?.day === day) last.shots.push(shot);
    else groups.push({ day, label: dayLabel(shot.brewedAt, now, timeZone), shots: [shot] });
  }
  return groups.map(({ label, shots }) => ({ label, shots }));
}

/** How many shots were brewed since Monday of this week; weeks start on Monday (docs/SPEC.md §1.8). */
export function shotsThisWeek(brewedAts: readonly number[], now: number, timeZone: string): number {
  return brewedAts.filter((b) => isThisWeek(b, now, timeZone)).length;
}

/** Brewed since Monday of this week, in the user's time zone (docs/SPEC.md §1.8). */
export function isThisWeek(brewedAt: number, now: number, timeZone: string): boolean {
  const today = dayNumber(localDate(now, timeZone));
  // Day 0 (1 Jan 1970) was a Thursday: Monday is 0 after shifting by 3.
  const monday = today - ((today + 3) % 7);
  const day = dayNumber(localDate(brewedAt, timeZone));
  return day >= monday && day <= today;
}

export type CoreValues = BrewValues & {
  grind: Thousandths;
  dose: Thousandths;
  yield: Thousandths | null;
  time: Thousandths | null;
};

/**
 * "1.6 · 18.0 → 38.5 g · 25.5 s". Decimals as on the shot form: the grind follows its dial, dose,
 * yield and time keep at least one. A missing yield or time is left out.
 */
export function coreValuesText(
  values: CoreValues,
  steps: { grind: Thousandths; dose: Thousandths; yield: Thousandths; time: Thousandths }
): string {
  const shown = (value: Thousandths, step: Thousandths, unit?: string, atLeast = 1) =>
    formatQuantity(value, { decimals: Math.max(atLeast, decimalsFor(value, step)), unit });
  const method = values.method ?? DEFAULT_METHOD;
  const grind = shown(values.grind, steps.grind, undefined, 0);
  // A brew's water stands where espresso's yield does, in whole grams unless it has decimals.
  const out =
    method === DEFAULT_METHOD
      ? values.yield === null
        ? null
        : shown(values.yield, steps.yield, 'g')
      : values.water == null
        ? null
        : formatQuantity(values.water, { decimals: decimalsFor(values.water, 1000), unit: 'g' });
  const brew =
    out === null
      ? shown(values.dose, steps.dose, 'g')
      : `${shown(values.dose, steps.dose)} → ${out}`;
  const parts = method === DEFAULT_METHOD ? [grind, brew] : [METHOD_LABEL[method], grind, brew];
  // A brew's total time is minutes long: whole seconds unless it has decimals.
  if (values.time !== null)
    parts.push(shown(values.time, steps.time, 's', method === DEFAULT_METHOD ? 1 : 0));
  if (values.steep != null)
    parts.push(
      formatQuantity(values.steep, { decimals: decimalsFor(values.steep, 1000), unit: 'h' })
    );
  return parts.join(' · ');
}

/** The taste on a Journal row: the balance in words, "Not rated" for an unrated shot without one. */
export function journalTasteText(score: number | null, balance: number | null): string {
  if (balance !== null) return tasteWords('balance', balance);
  return score === null ? 'Not rated' : '';
}

/** "12 days since roast": the roast age on the day of the shot. */
export function roastAgeText(roastDate: string, brewedAt: number, timeZone: string): string {
  const days = roastAgeDays(roastDate, brewedAt, timeZone);
  return `${days} ${days === 1 ? 'day' : 'days'} since roast`;
}

export type RecipeComparison =
  | { kind: 'no-value' }
  | { kind: 'not-enough' }
  /** `sigmas`: how many σ this shot lies from the others' average; null when the others do not vary. */
  | { kind: 'compared'; mean: number; sigmas: number | null };

/**
 * "Compared with this recipe": this shot's value against the recipe's other shots, never
 * itself. Needs two other shots with a value; σ is the sample standard deviation (n − 1).
 */
export function compareWithRecipe(
  value: number | null,
  others: readonly (number | null)[]
): RecipeComparison {
  if (value === null) return { kind: 'no-value' };
  const values = others.filter((v): v is number => v !== null);
  if (values.length < 2) return { kind: 'not-enough' };
  const average = mean(values)!;
  const sigma = standardDeviation(values)!;
  return {
    kind: 'compared',
    mean: average,
    sigmas: sigma === 0 ? null : (value - average) / sigma
  };
}

/** "Within normal range" within one σ; further away "1.7σ faster than usual" and the like. */
export function comparisonText(measure: 'time' | 'score', sigmas: number | null): string | null {
  if (sigmas === null) return null;
  // Compared as shown, to one decimal, so a sentence never reads "1.0σ faster than usual".
  const shown = Math.round(Math.abs(sigmas) * 10) / 10;
  if (shown <= 1) return 'Within normal range';
  const words =
    measure === 'time' ? (sigmas < 0 ? 'faster' : 'slower') : sigmas < 0 ? 'lower' : 'higher';
  return `${shown.toFixed(1)}σ ${words} than usual`;
}

/** A recipe in the Journal's recipe filter: "1.6 · 18.0 g · Daily routine · 3 shots". */
export function recipeFilterLabel(
  recipe: {
    grind: Thousandths;
    dose: Thousandths;
    routine: string | null;
    shotCount: number;
    /** Setup values that tell it apart from a recipe with the same values. */
    differences?: readonly string[];
  },
  steps: { grind: Thousandths; dose: Thousandths }
): string {
  const parts = [
    formatQuantity(recipe.grind, { decimals: decimalsFor(recipe.grind, steps.grind) }),
    formatQuantity(recipe.dose, {
      decimals: Math.max(1, decimalsFor(recipe.dose, steps.dose)),
      unit: 'g'
    })
  ];
  if (recipe.routine) parts.push(recipe.routine);
  parts.push(...(recipe.differences ?? []));
  parts.push(`${recipe.shotCount} ${recipe.shotCount === 1 ? 'shot' : 'shots'}`);
  return parts.join(' · ');
}

/**
 * For each recipe, the setup values in which it differs from the recipes with the same `values`
 * (grind, dose and routine), in the order given; empty when no other recipe has its values.
 */
export function setupDifferences(
  recipes: readonly { values: string; setup: readonly { key: string; text: string }[] }[]
): string[][] {
  return recipes.map((recipe) => {
    const group = recipes.filter((r) => r.values === recipe.values);
    if (group.length < 2) return [];
    const textOf = (r: (typeof recipes)[number], key: string) =>
      r.setup.find((part) => part.key === key)?.text ?? null;
    return recipe.setup
      .filter((part) => group.some((other) => textOf(other, part.key) !== part.text))
      .map((part) => part.text);
  });
}

export function dayNumber(isoDate: string): number {
  const [year, month, day] = isoDate.split('-').map(Number);
  return Date.UTC(year, month - 1, day) / 86_400_000;
}

/**
 * Recipes of one bean, its bags together, as the Journal's recipe filter shows them: recipes with the
 * same machine and fingerprint and a dose within 0.2 g of the first one are one, so a new bag brewed
 * the same way is not a second recipe in the list. In the order given; each group is named by its first.
 */
export function groupRecipes(
  recipes: readonly { id: string; machineId: string; fingerprint: string; dose: Thousandths }[]
): { id: string; ids: string[] }[] {
  const groups: { first: (typeof recipes)[number]; ids: string[] }[] = [];
  for (const recipe of recipes) {
    const group = groups.find(
      ({ first }) =>
        first.machineId === recipe.machineId &&
        first.fingerprint === recipe.fingerprint &&
        sameDose(first.dose, recipe.dose)
    );
    if (group) group.ids.push(recipe.id);
    else groups.push({ first: recipe, ids: [recipe.id] });
  }
  return groups.map(({ first, ids }) => ({ id: first.id, ids }));
}

export type ThreadPart = 'alone' | 'first' | 'middle' | 'last';

/**
 * The RecipeThread down a list of shots, newest first: neighbouring shots of one recipe are
 * joined. A shot whose recipe is not known yet (still on the phone) stands alone.
 */
export function recipeThread(shots: readonly { recipeId?: string | null }[]): ThreadPart[] {
  const same = (i: number, j: number) =>
    j >= 0 &&
    j < shots.length &&
    shots[i].recipeId != null &&
    shots[i].recipeId === shots[j].recipeId;
  return shots.map((_, i) => {
    const up = same(i, i - 1);
    const down = same(i, i + 1);
    return up && down ? 'middle' : up ? 'last' : down ? 'first' : 'alone';
  });
}

export type JournalValue = { label: string; value: string; unit: string | null; changed: boolean };

/**
 * A Journal row's values as small Metrics: grind, in, out (a brew's water) and time (a cold
 * brew's steep), a dash where one is missing. A value is changed (sage) when it differs from the
 * same bean's shot before it in the list, which is newest first.
 */
export function journalValues(
  shots: readonly (CoreValues & { beanName: string; grindStep: Thousandths })[],
  steps: { dose: Thousandths; yield: Thousandths; time: Thousandths }
): JournalValue[][] {
  const shown = (value: Thousandths | null | undefined, step: Thousandths, atLeast = 1) =>
    value == null
      ? '–'
      : formatQuantity(value, { decimals: Math.max(atLeast, decimalsFor(value, step)) });
  const parts = (s: (typeof shots)[number]) => {
    const espresso = (s.method ?? DEFAULT_METHOD) === DEFAULT_METHOD;
    const steep = !espresso && s.time === null && s.steep != null;
    return [
      { label: 'grind', value: shown(s.grind, s.grindStep, 0), unit: null },
      { label: 'in g', value: shown(s.dose, steps.dose), unit: null },
      espresso
        ? { label: 'out g', value: shown(s.yield, steps.yield), unit: null }
        : { label: 'water g', value: shown(s.water, 1000, 0), unit: null },
      steep
        ? { label: 'steep', value: shown(s.steep, 1000, 0), unit: 'h' }
        : { label: 'time', value: shown(s.time, steps.time, espresso ? 1 : 0), unit: 's' }
    ];
  };
  const all = shots.map(parts);
  return all.map((values, i) => {
    const j = shots.findIndex((s, k) => k > i && s.beanName === shots[i].beanName);
    const before = j < 0 ? null : all[j];
    return values.map((v, n) => ({
      ...v,
      changed:
        before !== null &&
        v.value !== '–' &&
        before[n].label === v.label &&
        before[n].value !== v.value
    }));
  });
}
