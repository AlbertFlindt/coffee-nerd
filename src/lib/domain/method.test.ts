import { describe, expect, it } from 'vitest';
import {
  brewValues,
  brewerFeatures,
  cardFeatures,
  hasTime,
  holderKind,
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

describe('pour over', () => {
  it('a dripper brews pour over', () => {
    expect(methodOfBrewer('dripper')).toBe('pour_over');
    expect(brewerKind('pour_over')).toBe('dripper');
  });

  it('its recipe is water, water temperature, the bloom and the pours', () => {
    expect(methodFeatures('pour_over').map((f) => f.key)).toEqual([
      'water',
      'temperature',
      'bloom_water',
      'bloom_time',
      'pours'
    ]);
  });

  it('starts from 15 g in 250 g at 94 °C, a 45 g bloom for 40 s and three pours', () => {
    const start = methodStart('pour_over');
    expect(start.dose).toBe(15000);
    expect(start.features).toMatchObject({
      water: { on: true, value: 250000 },
      temperature: { on: true, value: 94000 },
      bloom_water: { on: true, value: 45000 },
      bloom_time: { on: true, value: 40000 },
      pours: { on: true, choice: '3' }
    });
    expect(
      validateSetupAgainstMachine(
        { features: start.features, routine: null },
        { type: 'manual', features: methodFeatures('pour_over') }
      )
    ).toEqual([]);
  });

  it('water sits on the form beside the total time; the rest on the Setup sheet', () => {
    expect(cardFeatures('pour_over')).toEqual(['water']);
    expect(setupFeatures('pour_over').map((f) => f.key)).toEqual([
      'temperature',
      'bloom_water',
      'bloom_time',
      'pours'
    ]);
  });

  it('only espresso and pour over have a time, and a basket or a filter', () => {
    expect(hasTime('espresso')).toBe(true);
    expect(hasTime('pour_over')).toBe(true);
    expect(hasTime('cold_brew')).toBe(false);
    expect(holderKind('espresso')).toBe('basket');
    expect(holderKind('pour_over')).toBe('filter');
    expect(holderKind('cold_brew')).toBeNull();
  });
});

describe('cardFeatures', () => {
  it('cold brew shows water and steep time as cards; espresso none', () => {
    expect(cardFeatures('cold_brew')).toEqual(['water', 'steep_time']);
    expect(cardFeatures('espresso')).toEqual([]);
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

describe('brewValues', () => {
  it('takes the water and steep time from the setup, and leaves out what is off', () => {
    expect(brewValues('cold_brew', methodStart('cold_brew').features)).toEqual({
      method: 'cold_brew',
      water: 800000,
      steep: 18000
    });
    expect(
      brewValues('pour_over', {
        water: { label: 'Water', unit: 'g', on: false, value: 250000 }
      })
    ).toEqual({ method: 'pour_over', water: null, steep: null });
  });

  it('espresso has neither', () => {
    expect(brewValues('espresso', {})).toEqual({ method: 'espresso', water: null, steep: null });
  });
});
