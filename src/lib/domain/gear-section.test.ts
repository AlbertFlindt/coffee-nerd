import { describe, expect, it } from 'vitest';
import { sectionOf, sectionOfSlug, sectionSlug } from './gear-section';

describe('gear sections', () => {
  it('a section and its URL name go both ways', () => {
    for (const s of ['espresso', 'pour_over', 'cold_brew', 'grinders'] as const)
      expect(sectionOfSlug(sectionSlug(s))).toBe(s);
    expect(sectionSlug('pour_over')).toBe('pour-over');
  });

  it('an unknown URL name is no section', () => {
    expect(sectionOfSlug('aeropress')).toBeNull();
    expect(sectionOfSlug('pour_over')).toBe('pour_over');
  });

  it('every gear kind is listed in the section of the method that brews with it', () => {
    expect(sectionOf('machine')).toBe('espresso');
    expect(sectionOf('basket')).toBe('espresso');
    expect(sectionOf('dripper')).toBe('pour_over');
    expect(sectionOf('filter')).toBe('pour_over');
    expect(sectionOf('brewer')).toBe('cold_brew');
    expect(sectionOf('grinder')).toBe('grinders');
  });
});
