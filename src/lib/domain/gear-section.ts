// The Gear page's sections in a URL: one per brew method, then the grinders every method shares.
import { BREW_METHODS, type BrewMethod } from './method';

export type GearSection = BrewMethod | 'grinders';

export type SectionSlug = 'espresso' | 'pour-over' | 'cold-brew' | 'grinders';

/** The section's part of the URL: `/library/gear/pour-over`. */
export function sectionSlug(section: GearSection): SectionSlug {
  return section.replace('_', '-') as SectionSlug;
}

/** The section a URL names; null for anything else. */
export function sectionOfSlug(slug: string): GearSection | null {
  const section = slug.replace('-', '_');
  return section === 'grinders' || (BREW_METHODS as readonly string[]).includes(section)
    ? (section as GearSection)
    : null;
}

/** A section's title: the method's name, or "Grinders". */
export const SECTION_TITLE: Record<GearSection, string> = {
  espresso: 'Espresso',
  pour_over: 'Pour over',
  cold_brew: 'Cold brew',
  grinders: 'Grinders'
};

/** The gear kinds of each section, in the order its page lists them. */
export const SECTION_KINDS = {
  espresso: ['machine', 'basket'],
  pour_over: ['dripper', 'filter'],
  cold_brew: ['brewer'],
  grinders: ['grinder']
} as const satisfies Record<GearSection, readonly string[]>;

export type GearKind = (typeof SECTION_KINDS)[GearSection][number];

/** The section a gear kind is listed in. */
export function sectionOf(kind: GearKind): GearSection {
  return (Object.keys(SECTION_KINDS) as GearSection[]).find((s) =>
    (SECTION_KINDS[s] as readonly string[]).includes(kind)
  )!;
}
