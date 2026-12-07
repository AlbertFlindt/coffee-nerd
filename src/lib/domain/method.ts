// Brew methods. A recipe has one; it comes from the kind of gear in its brewer slot (`machine_id`,
// docs/SPEC.md §3, `recipe`). Espresso takes its features from the machine; the other methods have a
// fixed set of their own, kept in the recipe's setup snapshot like a machine's (§4.9).
import type { FeatureDefinition, FeatureValue } from './schemas';
import type { Thousandths } from './units';

export const BREW_METHODS = ['espresso', 'cold_brew', 'pour_over'] as const;
export type BrewMethod = (typeof BREW_METHODS)[number];

/** Espresso is the default: recipes from before brew methods, and every shot on a machine. */
export const DEFAULT_METHOD: BrewMethod = 'espresso';

export const METHOD_LABEL: Record<BrewMethod, string> = {
  espresso: 'Espresso',
  cold_brew: 'Cold brew',
  pour_over: 'Pour over'
};

/** The gear kind that brews each method, in the recipe's brewer slot. */
const BREWER_KIND = {
  espresso: 'machine',
  cold_brew: 'brewer',
  pour_over: 'dripper'
} as const satisfies Record<BrewMethod, string>;
export type BrewerKind = (typeof BREWER_KIND)[BrewMethod];

export function brewerKind(method: BrewMethod): BrewerKind {
  return BREWER_KIND[method];
}

/** The method a recipe is brewed by, from the kind of gear in its brewer slot; null for other gear. */
export function methodOfBrewer(kind: string): BrewMethod | null {
  const found = Object.entries(BREWER_KIND).find(([, k]) => k === kind);
  return found ? (found[0] as BrewMethod) : null;
}

/** Features that sit on the form as value cards instead of on the Setup sheet. */
const CARD_KEYS: ReadonlySet<string> = new Set(['water', 'steep_time']);

const feature = (
  key: string,
  label: string,
  value: FeatureDefinition['value'],
  switchable = false
): FeatureDefinition => ({ key, label, builtIn: false, enabled: true, switchable, value });

const FEATURES: Record<BrewMethod, FeatureDefinition[]> = {
  espresso: [],
  cold_brew: [
    feature('water', 'Water', { kind: 'number', unit: 'g', step: 10000, min: 10000 }),
    feature('steep_time', 'Steep', {
      kind: 'number',
      unit: 'h',
      step: 1000,
      min: 1000,
      max: 96000
    }),
    feature('steep_place', 'Steeps', {
      kind: 'choice',
      options: [
        { id: 'fridge', label: 'In the fridge' },
        { id: 'room', label: 'At room temperature' }
      ]
    }),
    feature('diluted', 'Diluted', { kind: 'toggle' }, true)
  ],
  // Comes with the dripper.
  pour_over: []
};

/** A method's own features, in order; espresso has none (they come from the machine). */
export function methodFeatures(method: BrewMethod): FeatureDefinition[] {
  return FEATURES[method];
}

/** The features a method shows on the Setup sheet: its own, without those on the form's cards. */
export function setupFeatures(method: BrewMethod): FeatureDefinition[] {
  return FEATURES[method].filter((f) => !CARD_KEYS.has(f.key));
}

/** Where a first brew of a method starts, without an earlier one to copy (§4.2). */
export function methodStart(method: BrewMethod): {
  dose: Thousandths;
  features: Record<string, FeatureValue>;
} {
  if (method === 'cold_brew')
    return {
      dose: 100000,
      features: {
        water: { label: 'Water', unit: 'g', on: true, value: 800000 },
        steep_time: { label: 'Steep', unit: 'h', on: true, value: 18000 },
        steep_place: { label: 'Steeps', on: true, choice: 'fridge' },
        diluted: { label: 'Diluted', on: false }
      }
    };
  return { dose: 18000, features: {} };
}

/** What the ratio divides by the dose: the water for a brew, the yield for espresso. */
export function ratioWater(
  method: BrewMethod,
  features: Record<string, FeatureValue>,
  yieldValue: Thousandths | null
): Thousandths | null {
  if (method === 'espresso') return yieldValue;
  return features.water?.on ? (features.water.value ?? null) : null;
}

/** The features a brewer's recipes hold: a machine's own list, or the fixed list of its method. */
export function brewerFeatures(kind: string, spec: unknown): FeatureDefinition[] {
  const method = methodOfBrewer(kind);
  if (method === 'espresso') return (spec as { features: FeatureDefinition[] }).features;
  return method ? FEATURES[method] : [];
}
