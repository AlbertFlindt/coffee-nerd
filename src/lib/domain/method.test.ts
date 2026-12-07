import { describe, expect, it } from 'vitest';
import {
  brewerFeatures,
  brewerKind,
  methodFeatures,
  methodOfBrewer,
  methodStart,
  ratioWater,
  setupFeatures
} from './method';
import { validateSetupAgainstMachine } from './schemas';

describe('methodOfBrewer', () => {
  it('a machine brews espresso, a brewer cold brew', () => {
    expect(methodOfBrewer('machine')).toBe('espresso');
    expect(methodOfBrewer('brewer')).toBe('cold_brew');
  });

  it('a grinder or a basket brews nothing', () => {
    expect(methodOfBrewer('grinder')).toBeNull();
    expect(methodOfBrewer('basket')).toBeNull();
  });

  it('each method has the one kind of brewer that brews it', () => {
    expect(methodOfBrewer(brewerKind('espresso'))).toBe('espresso');
    expect(methodOfBrewer(brewerKind('cold_brew'))).toBe('cold_brew');
  });
});

describe('cold brew', () => {
  it('its recipe is water, steep time, where it steeps and whether it is diluted', () => {
    expect(methodFeatures('cold_brew').map((f) => f.key)).toEqual([
      'water',
      'steep_time',
      'steep_place',
      'diluted'
    ]);
  });

  it('starts from 100 g of coffee in 800 g of water for 18 hours in the fridge, not diluted', () => {
    const start = methodStart('cold_brew');
    expect(start.dose).toBe(100000);
    expect(start.features.water).toMatchObject({ on: true, value: 800000 });
    expect(start.features.steep_time).toMatchObject({ on: true, value: 18000 });
    expect(start.features.steep_place).toMatchObject({ on: true, choice: 'fridge' });
    expect(start.features.diluted).toMatchObject({ on: false });
  });

  it('the starting values are a valid cold brew setup', () => {
    const start = methodStart('cold_brew');
    expect(
      validateSetupAgainstMachine(
        { features: start.features, routine: null },
        { type: 'manual', features: methodFeatures('cold_brew') }
      )
    ).toEqual([]);
  });

  it('water and steep time sit on the form, the rest on the Setup sheet', () => {
    expect(setupFeatures('cold_brew').map((f) => f.key)).toEqual(['steep_place', 'diluted']);
  });

  it('the ratio of a cold brew is its water to its coffee', () => {
    const { features } = methodStart('cold_brew');
    expect(ratioWater('cold_brew', features, null)).toBe(800000);
    expect(ratioWater('espresso', features, 36000)).toBe(36000);
  });
});

describe('brewerFeatures', () => {
  it('a machine’s are its own; a brewer’s are cold brew’s', () => {
    const own = methodFeatures('cold_brew').slice(0, 1);
    expect(brewerFeatures('machine', { features: own })).toBe(own);
    expect(brewerFeatures('brewer', { type: 'jar' })).toEqual(methodFeatures('cold_brew'));
    expect(brewerFeatures('grinder', {})).toEqual([]);
  });
});

describe('espresso', () => {
  it('has no features of its own: they come from the machine', () => {
    expect(methodFeatures('espresso')).toEqual([]);
  });
});
