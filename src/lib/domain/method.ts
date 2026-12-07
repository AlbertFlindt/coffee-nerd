// Brew methods. A recipe has one; it comes from the kind of gear it is brewed on (docs/SPEC.md §3, `recipe`).

export const BREW_METHODS = ['espresso', 'cold_brew', 'pour_over'] as const;
export type BrewMethod = (typeof BREW_METHODS)[number];

/** Espresso is the default: recipes from before brew methods, and every shot on a machine. */
export const DEFAULT_METHOD: BrewMethod = 'espresso';

/** The method a recipe is brewed by, from the kind of gear in its brewer slot (`machine_id`); null for other gear. */
export function methodOfBrewer(kind: string): BrewMethod | null {
  return kind === 'machine' ? 'espresso' : null;
}
