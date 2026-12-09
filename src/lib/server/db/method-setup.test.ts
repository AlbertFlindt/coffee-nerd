// My setup per brew method, brew prep for every method, and the Gear page by method.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { methodStart } from '../../domain/method';
import { readImport } from '../../domain/import';
import { openDatabase, type Db } from './client';
import { addRoutine, loadBrewPrep, loadRoutine, saveRoutine, useForNewShots } from './brew-prep';
import { exportEverything } from './export';
import { addGear, archiveGear, loadGearOverview, loadGearSection } from './gear';
import { importEverything } from './import';
import { loadMySetupForm, MySetupRejected, saveMySetup, type MySetupInput } from './my-setup';
import { appState, methodSetup, routine, user } from './schema';
import { seedReferenceSetup, type SeededIds } from './seed';
import { loadShotForm, type ShotFormData } from './shot-form';
import { addAccount, createAccount, removeAccount } from '../auth/account';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-method-setup-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 9, 17, 6, 0);
let db: Db;
let ids: SeededIds;
let counter = 0;
let dripperId: string;
let filterId: string;

beforeEach(() => {
  db = openDatabase(join(dir, `method-setup-${counter++}.db`));
  ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
  dripperId = addGear(db, ids.userId, { kind: 'dripper', name: 'V60', spec: { type: 'cone' } }, T0);
  filterId = addGear(
    db,
    ids.userId,
    { kind: 'filter', name: 'Hario paper', spec: { material: 'paper' } },
    T0
  );
});

function ready(data: ReturnType<typeof loadShotForm>): ShotFormData {
  if (data.state !== 'ready') throw new Error('Expected a ready shot form');
  return data;
}

const pourOverStart = methodStart('pour_over');

/** A pour over My setup as its form would post it. */
function pourOver(overrides: Partial<MySetupInput> = {}): MySetupInput {
  return {
    machineId: dripperId,
    grinderId: ids.grinderId,
    basketId: filterId,
    routineId: null,
    grind: 2200,
    dose: 16000,
    yield: null,
    features: {
      ...pourOverStart.features,
      water: { label: 'Water', unit: 'g', on: true, value: 260000 }
    },
    ...overrides
  };
}

function problems(input: unknown): string[] {
  try {
    saveMySetup(db, ids.userId, input, T0, 'pour_over');
  } catch (err) {
    if (err instanceof MySetupRejected) return err.problems;
    throw err;
  }
  throw new Error('Expected My setup to be refused');
}

/** A routine of the seeded steps, for the given methods. */
function prep(name: string, methods: ('espresso' | 'pour_over' | 'cold_brew')[]): string {
  const steps = loadRoutine(db, ids.userId, ids.routineId)!.steps.slice(0, 1);
  return addRoutine(db, ids.userId, { name, steps, methods }, T0);
}

describe('My setup per brew method', () => {
  it('the pour over form offers drippers, filters and the routines for pour over', () => {
    const forPourOver = prep('Rinse', ['pour_over']);
    const form = loadMySetupForm(db, ids.userId, 'pour_over');
    expect(form.method).toBe('pour_over');
    expect(form.machines.map((m) => m.id)).toEqual([dripperId]);
    expect(form.baskets.map((b) => b.id)).toEqual([filterId]);
    expect(form.routines.map((r) => r.id)).toEqual([forPourOver]);
    // Never saved, it starts as a first pour over does: the method's start, espresso's grinder and grind.
    expect(form.current).toMatchObject({
      machineId: null,
      grinderId: ids.grinderId,
      grind: 1600,
      dose: pourOverStart.dose,
      features: pourOverStart.features
    });
  });

  it('a saved pour over My setup is its own, apart from espresso’s', () => {
    saveMySetup(db, ids.userId, pourOver(), T0, 'pour_over');
    const form = loadMySetupForm(db, ids.userId, 'pour_over');
    expect(form.current).toMatchObject({
      machineId: dripperId,
      basketId: filterId,
      grind: 2200,
      dose: 16000,
      yield: null
    });
    expect(form.current.features.water.value).toBe(260000);
    expect(loadMySetupForm(db, ids.userId).current.machineId).toBe(ids.machineId);
  });

  it('saving again replaces it', () => {
    saveMySetup(db, ids.userId, pourOver(), T0, 'pour_over');
    saveMySetup(db, ids.userId, pourOver({ dose: 18000 }), T0 + 1, 'pour_over');
    const rows = db.select().from(methodSetup).where(eq(methodSetup.userId, ids.userId)).all();
    expect(rows.map((r) => [r.method, r.dose])).toEqual([['pour_over', 18000]]);
  });

  it('refuses a machine as the dripper, a basket as the filter and a routine not for pour over', () => {
    expect(problems(pourOver({ machineId: ids.machineId }))).toEqual([
      'This gear could not be found'
    ]);
    expect(problems(pourOver({ basketId: ids.basketId }))).toEqual([
      'This gear could not be found'
    ]);
    expect(problems(pourOver({ routineId: ids.routineId }))).toEqual([
      'This gear could not be found'
    ]);
  });

  it('refuses a pour over without its water', () => {
    const features = { ...pourOver().features, water: { label: 'Water', unit: 'g', on: true } };
    expect(problems(pourOver({ features }))).toEqual(['Set Water first.']);
  });

  it('a cold brew My setup has no filter', () => {
    const brewerId = addGear(
      db,
      ids.userId,
      { kind: 'brewer', name: 'Jar', spec: { type: 'jar' } },
      T0
    );
    const base = {
      machineId: brewerId,
      grinderId: ids.grinderId,
      routineId: null,
      grind: 3000,
      dose: 100000,
      yield: null,
      features: methodStart('cold_brew').features
    };
    expect(() =>
      saveMySetup(db, ids.userId, { ...base, basketId: filterId }, T0, 'cold_brew')
    ).toThrow(MySetupRejected);
    saveMySetup(db, ids.userId, { ...base, basketId: null }, T0, 'cold_brew');
    expect(loadMySetupForm(db, ids.userId, 'cold_brew').current.machineId).toBe(brewerId);
  });

  it('a bean’s first pour over starts from the pour over My setup', () => {
    const rinse = prep('Rinse', ['pour_over']);
    saveMySetup(db, ids.userId, pourOver({ routineId: rinse }), T0, 'pour_over');
    const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'pour_over'));
    expect(form.prefill).toMatchObject({
      source: 'my_setup',
      machineId: dripperId,
      basketId: filterId,
      routineId: rinse,
      grind: 2200,
      dose: 16000
    });
    expect(form.prefill.setup.features.water.value).toBe(260000);
    expect(form.prefill.setup.routine?.name).toBe('Rinse');
    expect(form.routines.map((r) => r.id)).toEqual([rinse]);
  });

  it('the espresso form offers only the routines for espresso', () => {
    prep('Rinse', ['pour_over']);
    const both = prep('Both', ['espresso', 'pour_over']);
    const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'espresso'));
    expect(form.routines.map((r) => r.id)).toEqual([ids.routineId, both]);
  });

  it('gear and routines a pour over My setup uses are not archived', () => {
    const rinse = prep('Rinse', ['pour_over']);
    saveMySetup(db, ids.userId, pourOver({ routineId: rinse }), T0, 'pour_over');
    expect(archiveGear(db, ids.userId, dripperId, T0)).toBe('in_my_setup');
    expect(archiveGear(db, ids.userId, filterId, T0)).toBe('in_my_setup');
    expect(loadRoutine(db, ids.userId, rinse)).toMatchObject({
      inMySetup: true,
      setupMethods: ['pour_over']
    });
  });

  it('a removed account takes its My setups with it', async () => {
    const { id } = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    const own = (kind: 'dripper' | 'grinder') =>
      addGear(
        db,
        id,
        kind === 'dripper'
          ? { kind, name: 'Kalita', spec: { type: 'flat' } }
          : {
              kind,
              name: 'Comandante',
              spec: {
                type: 'hand',
                burrs: 'conical',
                dial: { mode: 'stepped', step: 1000, finest: 0, coarsest: 40000 }
              }
            },
        T0
      );
    const input = { ...pourOver({ machineId: own('dripper'), grinderId: own('grinder') }) };
    saveMySetup(db, id, { ...input, basketId: null, grind: 20000 }, T0, 'pour_over');
    saveMySetup(db, ids.userId, pourOver(), T0, 'pour_over');
    removeAccount(db, ids.userId, id);
    expect(
      db
        .select()
        .from(methodSetup)
        .all()
        .map((r) => r.userId)
    ).toEqual([ids.userId]);
    expect(db.select().from(user).where(eq(user.id, id)).get()).toBeUndefined();
  });
});

describe('brew prep for every brew method', () => {
  it('a routine keeps the methods it is for, in a fixed order; without any it is refused', () => {
    const id = prep('Rinse', ['pour_over', 'espresso']);
    expect(loadRoutine(db, ids.userId, id)?.methods).toEqual(['espresso', 'pour_over']);
    expect(loadBrewPrep(db, ids.userId).routines.find((r) => r.id === id)?.methods).toEqual([
      'espresso',
      'pour_over'
    ]);
    const steps = loadRoutine(db, ids.userId, id)!.steps;
    expect(() =>
      saveRoutine(db, ids.userId, id, { name: 'Rinse', steps, methods: [] }, T0)
    ).toThrow(/methods: none/);
  });

  it('routines from before brew prep are espresso’s', () => {
    expect(db.select().from(routine).get()?.methods).toEqual(['espresso']);
    const steps = loadRoutine(db, ids.userId, ids.routineId)!.steps;
    const id = addRoutine(db, ids.userId, { name: 'Old', steps }, T0);
    expect(loadRoutine(db, ids.userId, id)?.methods).toEqual(['espresso']);
  });

  it('a method whose My setup uses the routine cannot be taken off it', () => {
    const steps = loadRoutine(db, ids.userId, ids.routineId)!.steps;
    expect(() =>
      saveRoutine(
        db,
        ids.userId,
        ids.routineId,
        { name: 'Daily routine', steps, methods: ['pour_over'] },
        T0
      )
    ).toThrow(/methods: in_my_setup/);
    saveRoutine(
      db,
      ids.userId,
      ids.routineId,
      { name: 'Daily routine', steps, methods: ['espresso', 'pour_over'] },
      T0
    );
    expect(loadRoutine(db, ids.userId, ids.routineId)?.methods).toEqual(['espresso', 'pour_over']);
  });

  it('used for new shots, a routine becomes the My setup routine of each method it is for', () => {
    saveMySetup(db, ids.userId, pourOver(), T0, 'pour_over');
    const rinse = prep('Rinse', ['pour_over']);
    expect(useForNewShots(db, ids.userId, rinse, T0)).toBe(true);
    expect(loadMySetupForm(db, ids.userId, 'pour_over').current.routineId).toBe(rinse);
    // Espresso's stays, and its next shot is not given a routine that is not for espresso.
    expect(loadMySetupForm(db, ids.userId).current.routineId).toBe(ids.routineId);
    expect(db.select().from(appState).get()?.nextRoutineId).toBe(rinse);
    const espresso = ready(loadShotForm(db, ids.userId, undefined, T0, 'espresso'));
    expect(espresso.prefill.routineId).toBe(ids.routineId);
  });

  it('a card names only the methods with a My setup as the ones it would become My setup’s routine for', () => {
    const both = prep('Both', ['espresso', 'pour_over']);
    const card = () => loadBrewPrep(db, ids.userId).routines.find((r) => r.id === both)!;
    expect(card().setupMethods).toEqual(['espresso']);
    saveMySetup(db, ids.userId, pourOver(), T0, 'pour_over');
    expect(card().setupMethods).toEqual(['espresso', 'pour_over']);
  });

  it('used for new shots without a My setup for its method, a routine is only for the next shot', () => {
    const rinse = prep('Rinse', ['pour_over']);
    expect(useForNewShots(db, ids.userId, rinse, T0)).toBe(true);
    expect(db.select().from(methodSetup).all()).toHaveLength(0);
    expect(db.select().from(appState).get()?.nextRoutineId).toBe(rinse);
    const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'pour_over'));
    expect(form.prefill.routineId).toBe(rinse);
  });
});

describe('the Gear page by brew method', () => {
  it('a row per method, then the grinders', () => {
    const overview = loadGearOverview(db, ids.userId);
    expect(overview.map((s) => s.section)).toEqual([
      'espresso',
      'pour_over',
      'cold_brew',
      'grinders'
    ]);
    expect(overview[0].lines).toEqual(['1 machine · 1 basket', 'My setup ready']);
    expect(overview[1].lines).toEqual(['1 dripper · 1 filter', 'My setup not set up yet']);
    expect(overview[2].lines).toEqual(['No brewer yet']);
    expect(overview[3].lines[0]).toBe('1 grinder');
  });

  it('a method’s section holds its My setup card and its own gear', () => {
    expect(loadGearSection(db, ids.userId, 'pour_over')).toMatchObject({
      mySetup: null,
      groups: [
        { kind: 'dripper', rows: [{ id: dripperId, isDefault: false }] },
        { kind: 'filter', rows: [{ id: filterId, isDefault: false }] }
      ]
    });
    saveMySetup(db, ids.userId, pourOver(), T0, 'pour_over');
    const page = loadGearSection(db, ids.userId, 'pour_over');
    expect(page.mySetup).toMatchObject({
      machine: 'V60',
      basket: 'Hario paper',
      routine: null,
      values: [
        { label: 'Dose', value: '16.0', unit: 'g' },
        { label: 'Water', value: '260', unit: 'g' },
        { label: 'Grind', value: '2.2', unit: null }
      ]
    });
    expect(page.groups[0].rows[0].isDefault).toBe(true);
    expect(loadGearSection(db, ids.userId, 'grinders')).toMatchObject({
      mySetup: null,
      groups: [{ kind: 'grinder', rows: [{ id: ids.grinderId, isDefault: true }] }]
    });
  });
});

describe('exporting and importing My setup per method and brew prep', () => {
  it('both come back in a new account', async () => {
    const rinse = prep('Rinse', ['pour_over']);
    saveMySetup(db, ids.userId, pourOver({ routineId: rinse }), T0, 'pour_over');
    const file = JSON.stringify(exportEverything(db, ids.userId, T0));

    const fresh = openDatabase(join(dir, `method-setup-${counter++}.db`));
    const accountId = await createAccount(
      fresh,
      { name: 'Demo', password: 'a long password', timeZone: 'UTC' },
      T0
    );
    const read = readImport(file);
    if (!read.ok) throw new Error(read.problem);
    importEverything(fresh, accountId, read.data, T0);
    expect(loadMySetupForm(fresh, accountId, 'pour_over').current).toMatchObject({
      machineId: dripperId,
      basketId: filterId,
      routineId: rinse,
      dose: 16000
    });
    expect(loadRoutine(fresh, accountId, rinse)?.methods).toEqual(['pour_over']);
  });

  it('a file from before has espresso routines and no other My setup', () => {
    const file = exportEverything(db, ids.userId, T0) as Record<string, unknown>;
    delete file.methodSetups;
    for (const r of file.routines as Record<string, unknown>[]) delete r.methods;
    const read = readImport(JSON.stringify(file));
    if (!read.ok) throw new Error(read.problem);
    expect(read.data.methodSetups).toEqual([]);
    expect(read.data.routines.every((r) => r.methods.join() === 'espresso')).toBe(true);
  });
});
