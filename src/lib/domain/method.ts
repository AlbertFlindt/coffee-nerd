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

/** Features that sit on the form as value cards instead of on the Setup sheet, in order. */
const CARDS: Record<BrewMethod, string[]> = {
  espresso: [],
  cold_brew: ['water', 'steep_time'],
  pour_over: ['water']
};

/** The method's features shown as value cards after grind and dose. */
export function cardFeatures(method: BrewMethod): string[] {
  return CARDS[method];
}

/** Espresso and pour over keep how long they ran; a cold brew's steep time is part of its recipe. */
export function hasTime(method: BrewMethod): boolean {
  return method !== 'cold_brew';
}

/** What holds the coffee in the recipe's basket slot: a basket for espresso, a filter for pour over. */
export function holderKind(method: BrewMethod): 'basket' | 'filter' | null {
  return method === 'espresso' ? 'basket' : method === 'pour_over' ? 'filter' : null;
}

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
  pour_over: [
    feature('water', 'Water', { kind: 'number', unit: 'g', step: 5000, min: 10000 }),
    {
      ...feature('temperature', 'Water temperature', {
        kind: 'number',
        unit: '°C',
        step: 1000,
        min: 70000,
        max: 100000
      }),
      // The Setup sheet shows it on its own row, as a machine's temperature.
      builtIn: true
    },
    feature('bloom_water', 'Bloom', { kind: 'number', unit: 'g', step: 5000, min: 5000 }, true),
    feature('bloom_time', 'Bloom time', { kind: 'seconds', step: 5000, min: 5000 }, true),
    feature('pours', 'Pours', {
      kind: 'choice',
      options: [1, 2, 3, 4, 5, 6].map((n) => ({
        id: String(n),
        label: n === 1 ? '1 pour' : `${n} pours`
      }))
    })
  ]
};

/** A method's own features, in order; espresso has none (they come from the machine). */
export function methodFeatures(method: BrewMethod): FeatureDefinition[] {
  return FEATURES[method];
}

/** The features a method shows on the Setup sheet: its own, without those on the form's cards. */
export function setupFeatures(method: BrewMethod): FeatureDefinition[] {
  return FEATURES[method].filter((f) => !CARDS[method].includes(f.key));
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
  if (method === 'pour_over')
    return {
      dose: 15000,
      features: {
        water: { label: 'Water', unit: 'g', on: true, value: 250000 },
        temperature: { label: 'Water temperature', unit: '°C', on: true, value: 94000 },
        bloom_water: { label: 'Bloom', unit: 'g', on: true, value: 45000 },
        bloom_time: { label: 'Bloom time', on: true, value: 40000 },
        pours: { label: 'Pours', on: true, choice: '3' }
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

/** What a brew adds to grind, dose, yield and time on a row or card: its method, water and steep time. */
export type BrewValues = {
  /** Espresso when left out. */
  method?: BrewMethod;
  water?: Thousandths | null;
  /** A cold brew's steep time, in hours. */
  steep?: Thousandths | null;
};

/** A recipe's brew values, from its method and setup features. */
export function brewValues(
  method: BrewMethod,
  features: Record<string, FeatureValue>
): Required<BrewValues> {
  const on = (key: string) => (features[key]?.on ? (features[key].value ?? null) : null);
  return { method, water: on('water'), steep: on('steep_time') };
}
