// The bean detail page's recipe rows. Pure, like the rest of the domain.
import { decimalsFor, decimalsForStep, formatQuantity, type Thousandths } from './units';
import {
  altitudeText,
  PROCESS_LABEL,
  ROAST_LEVEL_LABEL,
  roastDateText,
  type Process
} from './bean';
import { countryName } from './countries';

type Steps = { grind: Thousandths; dose: Thousandths; yield: Thousandths };

/** "Grind 1.6 · 18.0 g → 36.0 g": the yield is the latest shot's, left out without one. */
export function recipeTitle(
  recipe: { grind: Thousandths; dose: Thousandths; yield: Thousandths | null },
  steps: Steps
): string {
  const grams = (value: Thousandths, step: Thousandths) =>
    formatQuantity(value, { decimals: Math.max(1, decimalsFor(value, step)), unit: 'g' });
  const grind = formatQuantity(recipe.grind, { decimals: decimalsFor(recipe.grind, steps.grind) });
  const core = `Grind ${grind} · ${grams(recipe.dose, steps.dose)}`;
  return recipe.yield === null ? core : `${core} → ${grams(recipe.yield, steps.yield)}`;
}

/** A recipe row's values as small Metrics: grind, in, the latest shot's out, the average time. */
export function recipeValues(
  recipe: { grind: Thousandths; dose: Thousandths; yield: Thousandths | null },
  times: readonly (Thousandths | null)[],
  steps: Steps & { time: Thousandths }
): { label: string; value: string; unit: string | null }[] {
  const grams = (value: Thousandths | null, step: Thousandths) =>
    value === null
      ? '–'
      : formatQuantity(value, { decimals: Math.max(1, decimalsFor(value, step)) });
  const entered = times.filter((t): t is Thousandths => t !== null);
  let time = '–';
  if (entered.length > 0) {
    // Shown to the time step's decimals (at least one), like the times themselves.
    const decimals = Math.max(1, decimalsForStep(steps.time));
    const unit = 10 ** (3 - decimals);
    const average =
      Math.round(entered.reduce((sum, t) => sum + t, 0) / entered.length / unit) * unit;
    time = formatQuantity(average, { decimals });
  }
  return [
    {
      label: 'grind',
      value: formatQuantity(recipe.grind, { decimals: decimalsFor(recipe.grind, steps.grind) }),
      unit: null
    },
    { label: 'in g', value: grams(recipe.dose, steps.dose), unit: null },
    { label: 'out g', value: grams(recipe.yield, steps.yield), unit: null },
    { label: 'time', value: time, unit: 's' }
  ];
}

/** "Reused 4x" in cherry, "Tried once" with a hollow dot; "New recipe" without shots. */
export function recipeHistory(shotCount: number): { text: string; reused: boolean } {
  if (shotCount === 0) return { text: 'New recipe', reused: false };
  if (shotCount === 1) return { text: 'Tried once', reused: false };
  return { text: `Reused ${shotCount - 1}x`, reused: true };
}

/**
 * The about card's lines: roaster; country · region · process; variety · altitude · roast level;
 * "Roasted 4 Oct · Open". What is not set is left out, and so is a line left empty.
 */
export function aboutLines(
  bean: {
    roaster: string | null;
    countryCode: string | null;
    region: string | null;
    process: Process | null;
    variety: string | null;
    altitudeMinM: number | null;
    altitudeMaxM: number | null;
    roastLevel: keyof typeof ROAST_LEVEL_LABEL | null;
    roastDate: string;
    status: 'open' | 'finished';
  },
  today: string
): string[] {
  const line = (...parts: (string | null)[]) => parts.filter((p) => p).join(' · ');
  return [
    line(bean.roaster),
    line(
      bean.countryCode ? countryName(bean.countryCode) : null,
      bean.region,
      bean.process ? PROCESS_LABEL[bean.process] : null
    ),
    line(
      bean.variety,
      altitudeText(bean.altitudeMinM, bean.altitudeMaxM),
      bean.roastLevel ? ROAST_LEVEL_LABEL[bean.roastLevel] : null
    ),
    line(
      `Roasted ${roastDateText(bean.roastDate, today).date}`,
      bean.status === 'open' ? 'Open' : 'Finished'
    )
  ].filter((l) => l !== '');
}
