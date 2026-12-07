import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from './client';
import { newId } from './ids';
import { appState, bean, gear, shot, tag, userSettings } from './schema';
import { REFERENCE, seedReferenceSetup, type SeededIds } from './seed';
import { loadEditShotForm, loadShotForm, type ShotFormData } from './shot-form';
import { saveShot, type ShotInput } from './shots';
import { addGear } from './gear';
import { methodFeatures, methodStart } from '../../domain/method';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-shot-form-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 9, 17, 6, 0);
const MINUTE = 60_000;
let db: Db;
let ids: SeededIds;
let counter = 0;

beforeEach(() => {
  db = openDatabase(join(dir, `form-${counter++}.db`));
  ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
});

function ready(data: ReturnType<typeof loadShotForm>): ShotFormData {
  if (data.state !== 'ready') throw new Error(`Expected a ready form, got ${data.state}`);
  return data;
}

function save(overrides: Partial<ShotInput>, minutes: number) {
  const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'espresso'));
  const now = T0 + minutes * MINUTE;
  const { prefill } = form;
  return saveShot(
    db,
    ids.userId,
    {
      id: newId(now),
      beanId: prefill.beanId,
      machineId: prefill.machineId,
      grinderId: prefill.grinderId,
      basketId: prefill.basketId,
      routineId: prefill.routineId,
      grind: prefill.grind,
      dose: prefill.dose,
      setup: prefill.setup,
      yield: prefill.yield ?? 36000,
      time: prefill.time ?? 28000,
      taste: { score: null, balance: null, body: null, sweetness: null, aftertaste: null },
      tagIds: [],
      notes: null,
      brewedAt: now,
      ...overrides
    },
    now
  );
}

function addBean(values: Partial<typeof bean.$inferInsert> = {}): string {
  const id = newId(T0);
  db.insert(bean)
    .values({
      id,
      ownerId: ids.userId,
      name: 'Kenya Kiambu',
      process: 'washed',
      roastDate: '2026-10-10',
      createdAt: T0,
      updatedAt: T0,
      ...values
    })
    .run();
  return id;
}

describe('loadShotForm', () => {
  it('the next shot starts from the last shot’s own dose, and that recipe is reused', () => {
    save({}, 1);
    const saved = save(
      { dose: (ready(loadShotForm(db, ids.userId)).prefill.dose as number) + 100 },
      2
    );
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.prefill.dose).toBe(form.lastShot!.dose);
    expect(form.prefill.dose % 1000).toBe(100);
    expect(
      form.recipes.find((r) => r.id === (saved.status === 'saved' && saved.recipeId))
    ).toMatchObject({
      shotCount: 2
    });
  });

  it('the last shot is compared by its recipe’s dose; its own dose is kept beside it', () => {
    save({ dose: 18000 }, 1);
    save({ dose: 18200 }, 2);
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.lastShot).toMatchObject({ recipe: { dose: 18000 }, dose: 18200 });
    expect(form.prefill.dose).toBe(18200);
  });

  it('editing a shot starts from the dose it was brewed with', () => {
    const first = save({ dose: 18100 }, 1);
    if (first.status !== 'saved') throw new Error('not saved');
    const shotId = db.select({ id: shot.id }).from(shot).get()!.id;
    expect(loadEditShotForm(db, ids.userId, shotId)!.prefill.dose).toBe(18100);
  });

  it('a bean’s first shot starts from My setup, with an empty time', () => {
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.prefill).toMatchObject({
      source: 'my_setup',
      beanId: ids.beanId,
      grind: 1600,
      dose: 18000,
      yield: 36000,
      time: null
    });
    expect(form.prefill.taste).toEqual({
      score: null,
      balance: null,
      body: null,
      sweetness: null,
      aftertaste: null
    });
    expect(form.lastShot).toBeNull();
    expect(form.recipes).toEqual([]);
    expect(form.bean).toMatchObject({ id: ids.beanId, name: 'Guji Hambela', process: 'natural' });
    expect(form.machines.map((m) => m.name)).toEqual(['Lelit Bianca']);
    expect(form.grinders).toMatchObject([{ name: 'Timemore 064S', dial: { step: 100 } }]);
  });

  it('every machine and grinder you can pick, archived ones left out', () => {
    const add = (kind: 'machine' | 'grinder', name: string, archivedAt: number | null) => {
      const id = newId(T0);
      const spec = kind === 'machine' ? REFERENCE.machine.spec : REFERENCE.grinder.spec;
      db.insert(gear)
        .values({
          id,
          ownerId: ids.userId,
          kind,
          name,
          spec,
          archivedAt,
          createdAt: T0,
          updatedAt: T0
        })
        .run();
      return id;
    };
    add('grinder', 'Comandante C40', null);
    add('machine', 'Old Gaggia', T0);
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.machines.map((m) => m.name)).toEqual(['Lelit Bianca']);
    expect(form.machines[0].features.every((f) => f.enabled)).toBe(true);
    expect(form.grinders.map((g) => g.name)).toEqual(['Comandante C40', 'Timemore 064S']);
    // Switching the machine fills new features from My setup.
    expect(form.defaultFeatures).toMatchObject({ temperature: { on: true, value: 93000 } });
  });

  it('each step’s setting comes with the form, to change a step for one shot', () => {
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.stepSettings[ids.stepIds[0]]).toMatchObject({ kind: 'seconds', step: 1000 });
    expect(form.stepSettings[ids.stepIds[2]]).toMatchObject({ kind: 'number', unit: 'kg' });
  });

  it('a basket comes with its dose range for the hint', () => {
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.baskets).toEqual([
      { id: ids.basketId, name: 'VST · 18 g', doseRange: { from: 17000, to: 19000 } }
    ]);
  });

  it('the next shot starts from the last one, and knows the bean’s recipes', () => {
    const first = save({ taste: { ...noTaste, score: 8 } }, 1);
    save({ grind: 1500, time: 31000 }, 2);
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.prefill).toMatchObject({ source: 'last_shot', grind: 1500, time: 31000 });
    expect(form.lastShot).toMatchObject({ yield: 36000, time: 31000, recipe: { grind: 1500 } });
    const firstRecipe = form.recipes.find((r) => r.id === first.recipeId);
    expect(firstRecipe).toMatchObject({ shotCount: 1, lastScore: 8, machineId: ids.machineId });
    expect(form.recipes).toHaveLength(2);
  });

  it('the earlier score is the latest rated shot of the recipe', () => {
    save({ taste: { ...noTaste, score: 6 } }, 1);
    save({ taste: { ...noTaste, score: 8 } }, 2);
    save({}, 3);
    const [recipe] = ready(loadShotForm(db, ids.userId)).recipes;
    expect(recipe).toMatchObject({ shotCount: 3, lastScore: 8 });
  });

  it('a recipe marked Brew next is where the form starts', () => {
    const marked = save({ grind: 1700 }, 1);
    save({ grind: 1500 }, 2);
    db.update(appState).set({ brewNextRecipeId: marked.recipeId }).run();
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.prefill).toMatchObject({ source: 'brew_next', grind: 1700 });
    expect(form.lastShot?.recipe.grind).toBe(1500);
  });

  it('a Brew next mark on a bean that is no longer open is ignored', () => {
    const marked = save({ grind: 1700 }, 1);
    db.update(appState).set({ brewNextRecipeId: marked.recipeId }).run();
    db.update(bean).set({ status: 'finished' }).where(eq(bean.id, ids.beanId)).run();
    const kenya = addBean();
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.prefill).toMatchObject({ source: 'my_setup', beanId: kenya });
    expect(form.bean.id).toBe(kenya);
  });

  it('each open bean in the list has its roast age', () => {
    const form = ready(loadShotForm(db, ids.userId, undefined, T0 + 2 * 86_400_000));
    // The reference bean was roasted 12 days before the seed.
    expect(form.openBeans[0]).toMatchObject({ name: 'Guji Hambela', roastAgeDays: 14 });
  });

  it('each open bean in the list has its roaster, so bags with the same name tell apart', () => {
    addBean({ name: 'Crema', roaster: 'Kaffeværket' });
    addBean({ name: 'Crema' });
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.openBeans.map((b) => [b.name, b.roaster])).toEqual(
      expect.arrayContaining([
        ['Guji Hambela', 'Nordlys Roasters'],
        ['Crema', 'Kaffeværket'],
        ['Crema', null]
      ])
    );
  });

  it('choosing another open bean starts from that bean; Brew next of another bean waits', () => {
    const marked = save({}, 1);
    db.update(appState).set({ brewNextRecipeId: marked.recipeId }).run();
    const kenya = addBean();
    const form = ready(loadShotForm(db, ids.userId, kenya));
    expect(form.prefill).toMatchObject({ source: 'my_setup', beanId: kenya });
    expect(form.bean.name).toBe('Kenya Kiambu');
    expect(form.openBeans.map((b) => b.name).sort()).toEqual(['Guji Hambela', 'Kenya Kiambu']);
  });

  it('a bean that is finished or not yours is not offered and not used', () => {
    const finished = addBean({ name: 'Finished bean', status: 'finished' });
    const form = ready(loadShotForm(db, ids.userId, finished));
    expect(form.bean.id).toBe(ids.beanId);
    expect(form.openBeans.map((b) => b.id)).toEqual([ids.beanId]);
    expect(ready(loadShotForm(db, ids.userId, 'not-a-bean')).bean.id).toBe(ids.beanId);
  });

  it('without a current bean the form uses the newest open bean', () => {
    db.update(appState).set({ currentBeanId: null }).run();
    expect(ready(loadShotForm(db, ids.userId)).bean.id).toBe(ids.beanId);
  });

  it('a re-buy starts from the earlier bag’s best recipe, as a new recipe for this bag', () => {
    save({ grind: 1500, taste: { ...noTaste, score: 9 } }, 1);
    save({ grind: 1700, taste: { ...noTaste, score: 6 } }, 2);
    const again = addBean({ name: 'Guji Hambela', rebuyOfId: ids.beanId });
    const form = ready(loadShotForm(db, ids.userId, again));
    expect(form.prefill).toMatchObject({ source: 'rebuy', beanId: again, grind: 1500 });
    expect(form.recipes).toEqual([]);
    expect(form.lastShot).toBeNull();
  });

  it('archived gear in the last shot is swapped for My setup’s', () => {
    const otherBasket = newId(T0);
    db.insert(gear)
      .values({
        id: otherBasket,
        ownerId: ids.userId,
        kind: 'basket',
        name: 'IMS 20 g',
        spec: REFERENCE.basket.spec,
        createdAt: T0,
        updatedAt: T0
      })
      .run();
    save({ basketId: otherBasket }, 1);
    db.update(gear).set({ archivedAt: T0 }).where(eq(gear.id, otherBasket)).run();
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.prefill.basketId).toBe(ids.basketId);
    expect(form.baskets.map((b) => b.name)).toEqual(['VST · 18 g']);
    expect(form.gearNames[otherBasket]).toBe('IMS 20 g');
  });

  it('flavor notes come most used first, then A–Z', () => {
    const byName = Object.fromEntries(
      db
        .select()
        .from(tag)
        .all()
        .map((t) => [t.name, t.id])
    );
    save({ tagIds: [byName['Caramel'], byName['Winey']] }, 1);
    save({ tagIds: [byName['Winey']] }, 2);
    const names = ready(loadShotForm(db, ids.userId)).tags.map((t) => t.name);
    expect(names.slice(0, 4)).toEqual(['Winey', 'Caramel', 'Almond', 'Berry']);
    expect(names).toHaveLength(15);
  });

  it('the steps come from your settings', () => {
    db.update(userSettings).set({ doseStep: 500, yieldStep: 200, timeStep: 500 }).run();
    expect(ready(loadShotForm(db, ids.userId)).steps).toEqual({
      dose: 500,
      yield: 200,
      time: 500
    });
  });

  it('routines are offered as they are now, with step names and units', () => {
    const [routine] = ready(loadShotForm(db, ids.userId)).routines;
    expect(routine.name).toBe('Daily routine');
    expect(routine.routine.steps.map((s) => [s.name, s.unit ?? null, s.value])).toEqual([
      ['WDT', 's', 20000],
      ['Distributor', null, null],
      ['Tamp', 'kg', 15000],
      ['Puck screen', null, null]
    ]);
  });

  it('without My setup, there is nothing to brew with yet', () => {
    db.update(userSettings).set({ defaultMachineId: null }).run();
    expect(loadShotForm(db, ids.userId)).toEqual({ state: 'empty', missing: 'setup' });
  });

  it('without an open bean, there is nothing to brew yet', () => {
    db.update(appState).set({ currentBeanId: null }).run();
    db.update(bean).set({ status: 'finished' }).run();
    expect(loadShotForm(db, ids.userId)).toEqual({ state: 'empty', missing: 'bean' });
    expect(db.select().from(shot).all()).toHaveLength(0);
  });
});

const noTaste = { score: null, balance: null, body: null, sweetness: null, aftertaste: null };

describe('loadEditShotForm', () => {
  const rated = { score: 7, balance: -2, body: 6, sweetness: null, aftertaste: null };

  it('a shot keeps its own grinder in the list, even when archived since', () => {
    const { shotId } = save({}, 1);
    db.update(gear).set({ archivedAt: T0 }).where(eq(gear.id, ids.grinderId)).run();
    const form = loadEditShotForm(db, ids.userId, shotId)!;
    expect(form.grinders.map((g) => g.id)).toEqual([ids.grinderId]);
    expect(form.machines.map((m) => m.id)).toEqual([ids.machineId]);
  });

  it('starts from the shot itself: its values, taste, flavor notes and notes', () => {
    const berry = db.select().from(tag).where(eq(tag.name, 'Berry')).get()!;
    const { shotId } = save(
      { grind: 1500, yield: 38500, time: 25500, taste: rated, tagIds: [berry.id], notes: 'thin' },
      1
    );
    const form = ready(loadEditShotForm(db, ids.userId, shotId)!);
    expect(form.prefill).toMatchObject({ grind: 1500, dose: 18000, yield: 38500, time: 25500 });
    expect(form.edit).toEqual({
      shotId,
      brewedAt: expect.any(Number),
      taste: rated,
      tagIds: [berry.id],
      notes: 'thin'
    });
    expect(form.bean.id).toBe(ids.beanId);
  });

  it('compares with the bean’s shot before this one, and counts only earlier shots', () => {
    save({ yield: 36000 }, 1);
    const second = save({ yield: 37000, taste: rated }, 2).shotId;
    save({ yield: 39000 }, 3); // later: not seen when editing the second
    const form = ready(loadEditShotForm(db, ids.userId, second)!);
    expect(form.lastShot?.yield).toBe(36000);
    expect(form.recipes).toHaveLength(1);
    expect(form.recipes[0]).toMatchObject({ shotCount: 1, lastScore: null });
  });

  it('the first shot of a bean has nothing before it', () => {
    const first = save({}, 1).shotId;
    save({}, 2);
    const form = ready(loadEditShotForm(db, ids.userId, first)!);
    expect(form.lastShot).toBeNull();
    expect(form.recipes.every((r) => r.shotCount === 0)).toBe(true);
  });

  it('another open bean can be chosen; it is compared with its own shots before this one', () => {
    const shotId = save({}, 5).shotId;
    const other = newId(T0);
    db.insert(bean)
      .values({
        id: other,
        ownerId: ids.userId,
        name: 'Kiambu AA',
        roastDate: '2026-10-01',
        status: 'open',
        createdAt: T0,
        updatedAt: T0
      })
      .run();
    save({ beanId: other, grind: 1800 }, 3);
    save({ beanId: other, grind: 1900 }, 7); // after the edited shot
    const form = ready(loadEditShotForm(db, ids.userId, shotId, other)!);
    expect(form.bean.name).toBe('Kiambu AA');
    expect(form.lastShot?.recipe.grind).toBe(1800);
    expect(form.prefill.grind).toBe(1600); // the values stay the shot's
  });

  it('a finished own bean is not offered, but the shot keeps it until another is picked', () => {
    const shotId = save({}, 1).shotId;
    db.update(bean).set({ status: 'finished' }).where(eq(bean.id, ids.beanId)).run();
    const form = ready(loadEditShotForm(db, ids.userId, shotId)!);
    expect(form.openBeans.some((b) => b.id === ids.beanId)).toBe(false);
    expect(form.bean.id).toBe(ids.beanId);
  });

  it('another user’s shot is not found', () => {
    const shotId = save({}, 1).shotId;
    expect(loadEditShotForm(db, 'someone-else', shotId)).toBeNull();
  });
});

describe('loadShotForm per brew method', () => {
  const addBrewer = (name = 'Hario jar') =>
    addGear(db, ids.userId, { kind: 'brewer', name, spec: { type: 'jar' } }, T0);

  /** Saves a cold brew from the cold brew form as it opens. */
  function saveColdBrew(overrides: Partial<ShotInput>, minutes: number, beanId?: string) {
    const form = ready(loadShotForm(db, ids.userId, beanId, T0, 'cold_brew'));
    const now = T0 + minutes * MINUTE;
    const p = form.prefill;
    return saveShot(
      db,
      ids.userId,
      {
        id: newId(now),
        beanId: p.beanId,
        machineId: p.machineId,
        grinderId: p.grinderId,
        basketId: p.basketId,
        routineId: p.routineId,
        grind: p.grind,
        dose: p.dose,
        setup: p.setup,
        yield: null,
        time: null,
        taste: { score: null, balance: null, body: null, sweetness: null, aftertaste: null },
        tagIds: [],
        notes: null,
        brewedAt: now,
        ...overrides
      },
      now
    );
  }

  it('without a brewer only espresso is offered, even when cold brew is asked for', () => {
    const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'cold_brew'));
    expect(form.methods).toEqual(['espresso']);
    expect(form.method).toBe('espresso');
  });

  it('a first cold brew starts from the cold brew start with My setup’s grinder, without basket or puck prep', () => {
    const brewerId = addBrewer();
    const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'cold_brew'));
    expect(form.methods).toEqual(['espresso', 'cold_brew']);
    expect(form.method).toBe('cold_brew');
    expect(form.machines.map((m) => m.id)).toEqual([brewerId]);
    expect(form.machines[0].features.map((f) => f.key)).toEqual(
      methodFeatures('cold_brew').map((f) => f.key)
    );
    expect(form.baskets).toEqual([]);
    expect(form.routines).toEqual([]);
    expect(form.prefill).toMatchObject({
      source: 'my_setup',
      machineId: brewerId,
      grinderId: ids.grinderId,
      basketId: null,
      routineId: null,
      dose: 100000,
      yield: null,
      time: null
    });
    expect(form.prefill.setup).toEqual({
      features: methodStart('cold_brew').features,
      routine: null
    });
  });

  it('the next cold brew of a bean starts from its last cold brew, not from its espresso', () => {
    addBrewer();
    save({}, 1);
    saveColdBrew({ grind: 3200, dose: 120000 }, 2);
    save({}, 3);
    const coldBrew = ready(loadShotForm(db, ids.userId, undefined, T0, 'cold_brew'));
    expect(coldBrew.prefill).toMatchObject({ source: 'last_shot', grind: 3200, dose: 120000 });
    expect(coldBrew.recipes).toHaveLength(1);
    expect(coldBrew.lastShot?.recipe.grind).toBe(3200);
    // The espresso form leaves the cold brew out.
    const espresso = ready(loadShotForm(db, ids.userId, undefined, T0, 'espresso'));
    expect(espresso.prefill.grind).toBe(1600);
    expect(espresso.recipes.every((r) => r.machineId === ids.machineId)).toBe(true);
  });

  it('a bean’s first cold brew starts from your last cold brew of any bean', () => {
    const brewerId = addBrewer();
    addBrewer('Toddy');
    const water = { label: 'Water', unit: 'g', on: true, value: 1000000 };
    saveColdBrew(
      {
        grind: 3400,
        setup: { features: { ...methodStart('cold_brew').features, water }, routine: null }
      },
      1
    );
    const other = addBean();
    const form = ready(loadShotForm(db, ids.userId, other, T0, 'cold_brew'));
    expect(form.prefill).toMatchObject({
      source: 'my_setup',
      beanId: other,
      machineId: brewerId,
      grind: 3400
    });
    expect(form.prefill.setup.features.water).toEqual(water);
  });

  it('without a method asked for, the form opens on the method of your latest shot', () => {
    addBrewer();
    saveColdBrew({}, 1);
    expect(ready(loadShotForm(db, ids.userId)).method).toBe('cold_brew');
    save({}, 2);
    expect(ready(loadShotForm(db, ids.userId)).method).toBe('espresso');
  });

  it('a cold brew marked Brew next opens the cold brew form; asking for espresso leaves the mark', () => {
    addBrewer();
    const { recipeId } = saveColdBrew({ grind: 3300 }, 1);
    save({}, 2);
    db.update(appState)
      .set({ brewNextRecipeId: recipeId })
      .where(eq(appState.userId, ids.userId))
      .run();
    const form = ready(loadShotForm(db, ids.userId));
    expect(form.method).toBe('cold_brew');
    expect(form.prefill).toMatchObject({ source: 'brew_next', grind: 3300 });
    const espresso = ready(loadShotForm(db, ids.userId, undefined, T0, 'espresso'));
    expect(espresso.prefill.source).toBe('last_shot');
  });

  it('editing a cold brew offers the brewers, without baskets or puck prep', () => {
    const brewerId = addBrewer();
    const { shotId } = saveColdBrew({}, 1);
    const form = loadEditShotForm(db, ids.userId, shotId)!;
    expect(form.method).toBe('cold_brew');
    expect(form.machines.map((m) => m.id)).toEqual([brewerId]);
    expect(form.baskets).toEqual([]);
    expect(form.routines).toEqual([]);
  });
});

describe('loadShotForm for pour over', () => {
  it('offers drippers and filters; a first pour over starts with your first filter', () => {
    const dripperId = addGear(
      db,
      ids.userId,
      { kind: 'dripper', name: 'V60', spec: { type: 'cone' } },
      T0
    );
    const filterId = addGear(
      db,
      ids.userId,
      { kind: 'filter', name: 'Hario paper', spec: { material: 'paper' } },
      T0
    );
    const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'pour_over'));
    expect(form.methods).toEqual(['espresso', 'pour_over']);
    expect(form.machines.map((m) => m.id)).toEqual([dripperId]);
    expect(form.baskets.map((b) => b.id)).toEqual([filterId]);
    expect(form.prefill).toMatchObject({
      machineId: dripperId,
      basketId: filterId,
      dose: 15000,
      time: null
    });
    expect(form.prefill.setup.features).toEqual(methodStart('pour_over').features);
  });

  it('without a filter a pour over starts with none', () => {
    addGear(db, ids.userId, { kind: 'dripper', name: 'V60', spec: { type: 'cone' } }, T0);
    const form = ready(loadShotForm(db, ids.userId, undefined, T0, 'pour_over'));
    expect(form.baskets).toEqual([]);
    expect(form.prefill.basketId).toBeNull();
  });
});
