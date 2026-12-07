import { describe, expect, it } from 'vitest';
import { methodOfBrewer } from './method';

describe('methodOfBrewer', () => {
  it('a machine brews espresso', () => {
    expect(methodOfBrewer('machine')).toBe('espresso');
  });

  it('a grinder or a basket brews nothing', () => {
    expect(methodOfBrewer('grinder')).toBeNull();
    expect(methodOfBrewer('basket')).toBeNull();
  });
});
