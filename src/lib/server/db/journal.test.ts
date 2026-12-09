import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { methodStart } from '../../domain/method';
import { openDatabase, type Db } from './client';
import { addGear } from './gear';
import { newId } from './ids';
import { loadJournal, loadShotDetail } from './journal';
import { bean, recipe, tag, user, userSettings } from './schema';
import { REFERENCE, seedReferenceSetup, type SeededIds } from './seed';
import { saveShot, type ShotInput } from './shots';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-journal-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Saturday 17 Oct 2026, 08:00 in Copenhagen (the seed's time zone).
const T0 = Date.UTC(2026, 9, 17, 6, 0);
const MINUTE = 60_000;
const DAY = 86_400_000;
let db: Db;
let ids: SeededIds;
let counter = 0;

beforeEach(() => {
  db = openDatabase(join(dir, `journal-${counter++}.db`));
  ids = seedReferenceSetup(db, { now: T0 - 30 * DAY, name: 'Demo', passwordHash: 'x' });
});

function shotAt(brewedAt: number, overrides: Partial<ShotInput> = {}): ShotInput {
  return {
    id: newId(brewedAt),
    beanId: ids.beanId,
    machineId: ids.machineId,
    grinderId: ids.grinderId,
    basketId: ids.basketId,
    routineId: ids.routineId,
    grind: 1600,
    dose: 18000,
    setup: {
      features: { ...REFERENCE.myFeatures },
      routine: {
        name: 'Daily routine',
        steps: [
          { stepId: ids.stepIds[0], name: 'WDT', unit: 's', value: 20000 },
          { stepId: ids.stepIds[1], name: 'Distributor', value: null },
          { stepId: ids.stepIds[2], name: 'Tamp', unit: 'kg', value: 15000 },
          { stepId: ids.stepIds[3], name: 'Puck screen', value: null }
        ]
      }
    },
    yield: 36000,
    time: 28000,
    taste: { score: 8, balance: 0, body: null, sweetness: null, aftertaste: null },
    tagIds: [],
    notes: null,
    brewedAt,
    ...overrides
  };
}

const save = (input: ShotInput) => saveShot(db, ids.userId, input, input.brewedAt).shotId;

function secondBean(): string {
  const id = newId(T0);
  db.insert(bean)
    .values({
      id,
      ownerId: ids.userId,
      name: 'Kiambu AA',
      roastDate: '2026-10-01',
      status: 'open',
      createdAt: T0,
      updatedAt: T0
    })
    .run();
  return id;
}

/** A new bag of the seeded Guji Hambela from Nordlys Roasters, roasted later. */
function newBag(): string {
  const id = newId(T0 + 1);
  db.insert(bean)
    .values({
      id,
      ownerId: ids.userId,
      name: 'Guji Hambela',
      roaster: 'Nordlys Roasters',
      roastDate: '2026-10-12',
      status: 'open',
      createdAt: T0,
      updatedAt: T0
    })
    .run();
  return id;
}

describe('loadJournal', () => {
  it('every shot, newest first, with its bean, values and taste', () => {
    save(shotAt(T0 - 4 * DAY));
    save(
      shotAt(T0 - DAY, {
        taste: { score: null, balance: null, body: null, sweetness: null, aftertaste: null }
      })
    );
    save(
      shotAt(T0 - 10 * MINUTE, {
        yield: 38500,
        time: 25500,
        taste: { score: 7, balance: -2, body: null, sweetness: null, aftertaste: null }
      })
    );

    const journal = loadJournal(db, ids.userId, {}, T0);
    expect(journal.shots.map((s) => [s.beanName, s.score, s.balance, s.yield])).toEqual([
      ['Guji Hambela', 7, -2, 38500],
      ['Guji Hambela', null, null, 36000],
      ['Guji Hambela', 8, 0, 36000]
    ]);
    expect(journal.timeZone).toBe('Europe/Copenhagen');
    expect(journal.steps).toEqual({ dose: 100, yield: 100, time: 1000 });
  });

  it('each row says how often its recipe had been brewed before it', () => {
    save(shotAt(T0 - 3 * DAY)); // new recipe
    save(shotAt(T0 - 2 * DAY, { grind: 1500 })); // new recipe
    save(shotAt(T0 - DAY)); // reused 1x
    save(shotAt(T0 - MINUTE)); // reused 2x
    const tags = loadJournal(db, ids.userId, {}, T0).shots.map((s) => s.recipeTag);
    expect(tags).toEqual([
      { kind: 'reused', shotCount: 2 },
      { kind: 'reused', shotCount: 1 },
      { kind: 'new', changes: [] },
      { kind: 'new', changes: [] }
    ]);
  });

  it('each row knows its recipe’s last score before it', () => {
    const unrated = { score: null, balance: null, body: null, sweetness: null, aftertaste: null };
    save(shotAt(T0 - 3 * DAY)); // 8
    save(shotAt(T0 - 2 * DAY, { taste: unrated }));
    save(shotAt(T0 - DAY, { grind: 1500, taste: unrated })); // another recipe
    save(shotAt(T0 - MINUTE, { taste: unrated }));
    expect(loadJournal(db, ids.userId, {}, T0).shots.map((s) => s.previousScore)).toEqual([
      8,
      null,
      8,
      null
    ]);
  });

  it('"9 shots this week" counts from Monday, in the user’s time zone', () => {
    save(shotAt(T0 - MINUTE)); // Saturday
    save(shotAt(Date.UTC(2026, 9, 11, 22, 30))); // Monday 00:30 in Copenhagen
    save(shotAt(Date.UTC(2026, 9, 11, 21, 30))); // Sunday 23:30 in Copenhagen
    expect(loadJournal(db, ids.userId, {}, T0).shotsThisWeek).toBe(2);
  });

  it('filter by bean; the bean list holds the beans that have shots', () => {
    const kiambu = secondBean();
    save(shotAt(T0 - 2 * DAY));
    save(shotAt(T0 - DAY, { beanId: kiambu }));
    const all = loadJournal(db, ids.userId, {}, T0);
    expect(all.beans.map((b) => b.name)).toEqual(['Kiambu AA', 'Guji Hambela']);
    const filtered = loadJournal(db, ids.userId, { beanId: kiambu }, T0);
    expect(filtered.shots.map((s) => s.beanName)).toEqual(['Kiambu AA']);
    expect(filtered.beanId).toBe(kiambu);
  });

  it('bags of the same bean are one bean in the list, named by the bag brewed last', () => {
    const bag = newBag();
    const kiambu = secondBean();
    save(shotAt(T0 - 3 * DAY));
    save(shotAt(T0 - 2 * DAY, { beanId: kiambu }));
    save(shotAt(T0 - DAY, { beanId: bag }));
    const all = loadJournal(db, ids.userId, {}, T0);
    expect(all.beans).toEqual([
      { id: bag, name: 'Guji Hambela', roaster: 'Nordlys Roasters' },
      { id: kiambu, name: 'Kiambu AA', roaster: null }
    ]);
    // Either bag chooses the bean, with the shots of both bags.
    for (const beanId of [bag, ids.beanId]) {
      const guji = loadJournal(db, ids.userId, { beanId }, T0);
      expect(guji.beanId).toBe(bag);
      expect(guji.shots.map((s) => s.brewedAt)).toEqual([T0 - DAY, T0 - 3 * DAY]);
    }
  });

  it('the same recipe brewed from two bags is one recipe in the filter', () => {
    const bag = newBag();
    save(shotAt(T0 - 4 * DAY));
    save(shotAt(T0 - 3 * DAY, { grind: 1500 }));
    save(shotAt(T0 - 2 * DAY, { beanId: bag }));
    save(shotAt(T0 - DAY, { beanId: bag, dose: 18100 }));
    const guji = loadJournal(db, ids.userId, { beanId: bag }, T0);
    expect(guji.recipes.map((r) => r.label)).toEqual([
      '1.6 · 18.0 g · Daily routine · 3 shots',
      '1.5 · 18.0 g · Daily routine · 1 shot'
    ]);
    const same = loadJournal(db, ids.userId, { beanId: bag, recipeId: guji.recipes[0].id }, T0);
    expect(same.shots.map((s) => s.brewedAt)).toEqual([T0 - DAY, T0 - 2 * DAY, T0 - 4 * DAY]);
    // The older bag chooses the same bean, and its recipe the same entry.
    expect(loadJournal(db, ids.userId, { beanId: ids.beanId }, T0).recipes).toEqual(guji.recipes);
    const oldRecipeId = db
      .select({ id: recipe.id })
      .from(recipe)
      .where(and(eq(recipe.beanId, ids.beanId), eq(recipe.grind, 1600)))
      .get()!.id;
    expect(loadJournal(db, ids.userId, { beanId: bag, recipeId: oldRecipeId }, T0).recipeId).toBe(
      guji.recipes[0].id
    );
  });

  it('with a bean chosen, its recipes, most recently brewed first, filter the list', () => {
    const kiambu = secondBean();
    save(shotAt(T0 - 4 * DAY)); // recipe A
    save(shotAt(T0 - 3 * DAY, { grind: 1500 })); // recipe B
    save(shotAt(T0 - 2 * DAY)); // recipe A
    save(shotAt(T0 - DAY, { beanId: kiambu }));
    expect(loadJournal(db, ids.userId, {}, T0).recipes).toEqual([]);

    const guji = loadJournal(db, ids.userId, { beanId: ids.beanId }, T0);
    expect(guji.recipes.map((r) => r.label)).toEqual([
      '1.6 · 18.0 g · Daily routine · 2 shots',
      '1.5 · 18.0 g · Daily routine · 1 shot'
    ]);
    const onlyB = loadJournal(
      db,
      ids.userId,
      { beanId: ids.beanId, recipeId: guji.recipes[1].id },
      T0
    );
    expect(onlyB.recipeId).toBe(guji.recipes[1].id);
    expect(onlyB.shots.map((s) => s.grind)).toEqual([1500]);
  });

  it('the recipe filter marks the best recipe, not the one lucky shot', () => {
    const taste = (score: number) => ({ ...shotAt(0).taste!, score });
    [8, 9, 8, 9].forEach((score, i) => save(shotAt(T0 - (10 - i) * DAY, { taste: taste(score) }))); // steady
    save(shotAt(T0 - 5 * DAY, { grind: 1500, taste: taste(5) })); // poor
    save(shotAt(T0 - 2 * DAY, { grind: 1400, taste: taste(9) })); // lucky
    const guji = loadJournal(db, ids.userId, { beanId: ids.beanId }, T0);
    expect(guji.recipes.map((r) => [r.label, r.best])).toEqual([
      ['1.4 · 18.0 g · Daily routine · 1 shot', false],
      ['1.5 · 18.0 g · Daily routine · 1 shot', false],
      ['1.6 · 18.0 g · Daily routine · 4 shots', true]
    ]);
  });

  it('recipes that differ only in setup say which value tells them apart', () => {
    const at94 = shotAt(T0 - 2 * DAY);
    at94.setup.features = {
      ...at94.setup.features,
      temperature: { ...at94.setup.features.temperature, value: 94000 }
    };
    save(at94);
    save(shotAt(T0 - DAY));
    const labels = loadJournal(db, ids.userId, { beanId: ids.beanId }, T0).recipes.map(
      (r) => r.label
    );
    expect(labels).toEqual([
      '1.6 · 18.0 g · Daily routine · 93 °C · 1 shot',
      '1.6 · 18.0 g · Daily routine · 94 °C · 1 shot'
    ]);
  });

  it('recipes that differ only in a step value name it', () => {
    const longer = shotAt(T0 - 2 * DAY);
    longer.setup.routine = {
      ...longer.setup.routine!,
      steps: longer.setup.routine!.steps.map((step, i) =>
        i === 0 ? { ...step, value: 30000 } : step
      )
    };
    save(longer);
    save(shotAt(T0 - DAY));
    const labels = loadJournal(db, ids.userId, { beanId: ids.beanId }, T0).recipes.map(
      (r) => r.label
    );
    expect(labels).toEqual([
      '1.6 · 18.0 g · Daily routine · WDT 20 s · 1 shot',
      '1.6 · 18.0 g · Daily routine · WDT 30 s · 1 shot'
    ]);
  });

  it('a recipe filter needs its bean; without one it is ignored', () => {
    save(shotAt(T0 - DAY));
    const recipeId = loadJournal(db, ids.userId, { beanId: ids.beanId }, T0).recipes[0].id;
    expect(loadJournal(db, ids.userId, { recipeId }, T0)).toMatchObject({ recipeId: null });
  });

  it('"Unrated · N" counts the unrated shots and filters to them', () => {
    const unrated = { score: null, balance: -1, body: null, sweetness: null, aftertaste: null };
    save(shotAt(T0 - 3 * DAY));
    save(shotAt(T0 - 2 * DAY, { taste: unrated }));
    save(shotAt(T0 - DAY, { taste: unrated }));
    const journal = loadJournal(db, ids.userId, {}, T0);
    expect(journal.unratedCount).toBe(2);
    const only = loadJournal(db, ids.userId, { unrated: true }, T0);
    expect(only.shots).toHaveLength(2);
    expect(only.shots.every((s) => s.score === null)).toBe(true);
  });

  it('the unrated count follows the bean filter', () => {
    const kiambu = secondBean();
    const unrated = { score: null, balance: null, body: null, sweetness: null, aftertaste: null };
    save(shotAt(T0 - 2 * DAY, { taste: unrated }));
    save(shotAt(T0 - DAY, { beanId: kiambu, taste: unrated }));
    expect(loadJournal(db, ids.userId, { beanId: kiambu }, T0).unratedCount).toBe(1);
  });

  it('shows only the signed-in user’s shots; an unknown bean filter shows all', () => {
    save(shotAt(T0 - DAY));
    const otherId = otherUser();
    expect(loadJournal(db, otherId, {}, T0).shots).toEqual([]);
    expect(loadJournal(db, ids.userId, { beanId: 'nope' }, T0)).toMatchObject({ beanId: null });
  });
});

describe('loadShotDetail', () => {
  it('the bean’s shot before this one, so the values that changed can show it', () => {
    save(shotAt(T0 - 2 * DAY, { grind: 1500, time: 30000 }));
    const before = save(shotAt(T0 - DAY, { time: 28000 }));
    const id = save(shotAt(T0 - MINUTE, { time: 25500 }));
    expect(loadShotDetail(db, ids.userId, id)!.previous).toEqual({
      grind: 1600,
      dose: 18000,
      yield: 36000,
      time: 28000
    });
    expect(loadShotDetail(db, ids.userId, before)!.previous).toMatchObject({ grind: 1500 });
  });

  it('the bean’s first shot has nothing before it', () => {
    const id = save(shotAt(T0 - MINUTE));
    expect(loadShotDetail(db, ids.userId, id)!.previous).toBeNull();
  });

  it('the recipe’s shot count and its other shots, without this one', () => {
    save(shotAt(T0 - 3 * DAY, { time: 28000 }));
    save(shotAt(T0 - 2 * DAY, { grind: 1500 })); // another recipe
    save(
      shotAt(T0 - DAY, {
        time: 29000,
        taste: { score: 7, balance: null, body: null, sweetness: null, aftertaste: null }
      })
    );
    const id = save(shotAt(T0 - MINUTE, { time: 25500 }));
    const detail = loadShotDetail(db, ids.userId, id)!;
    expect(detail.recipe.shotCount).toBe(3);
    expect(detail.recipe.others).toEqual([
      { time: 28000, score: 8 },
      { time: 29000, score: 7 }
    ]);
  });

  it('the bean, roast age, gear, setup, puck prep steps, values, taste, flavor notes and notes', () => {
    const berry = db.select().from(tag).where(eq(tag.name, 'Berry')).get()!;
    save(shotAt(T0 - DAY));
    const id = save(
      shotAt(T0 - 10 * MINUTE, {
        yield: 38500,
        time: 25500,
        taste: { score: 7, balance: -2, body: 7, sweetness: 8, aftertaste: null },
        tagIds: [berry.id],
        notes: 'Ran fast, a bit thin.'
      })
    );
    const detail = loadShotDetail(db, ids.userId, id)!;
    expect(detail).toMatchObject({
      beanName: 'Guji Hambela',
      roastDate: REFERENCE_ROAST(),
      gear: 'Lelit Bianca · Timemore 064S · VST · 18 g',
      setup: '93 °C · Flat 9.0 bar · Preinfusion 4 s · Low bar start 5 s at 2.0 bar',
      prep: 'Daily routine: WDT 20 s · Distributor · Tamp 15 kg · Puck screen',
      recipeTag: { kind: 'reused', shotCount: 1 },
      grind: 1600,
      dose: 18000,
      yield: 38500,
      time: 25500,
      taste: { score: 7, balance: -2, body: 7, sweetness: 8, aftertaste: null },
      flavors: ['Berry'],
      notes: 'Ran fast, a bit thin.',
      timeZone: 'Europe/Copenhagen'
    });
  });

  it('a recipe’s first shot names what changed since the bean’s shot before it', () => {
    const first = save(shotAt(T0 - 2 * DAY));
    const second = save(shotAt(T0 - DAY, { grind: 1500, dose: 18500 }));
    expect(loadShotDetail(db, ids.userId, first)!.recipeTag).toEqual({ kind: 'new', changes: [] });
    expect(loadShotDetail(db, ids.userId, second)!.recipeTag).toEqual({
      kind: 'new',
      changes: ['grind', 'dose']
    });
  });

  it('another user’s shot, or an unknown one, is not found', () => {
    const id = save(shotAt(T0 - DAY));
    const otherId = otherUser();
    expect(loadShotDetail(db, otherId, id)).toBeNull();
    expect(loadShotDetail(db, ids.userId, 'nope')).toBeNull();
  });
});

function otherUser(): string {
  const id = newId(T0);
  db.insert(user)
    .values({
      id,
      name: 'Other',
      nameKey: 'other',
      passwordHash: 'x',
      createdAt: T0,
      updatedAt: T0
    })
    .run();
  db.insert(userSettings)
    .values({ userId: id, timeZone: 'UTC', createdAt: T0, updatedAt: T0 })
    .run();
  return id;
}

function REFERENCE_ROAST(): string {
  return db.select({ roastDate: bean.roastDate }).from(bean).where(eq(bean.id, ids.beanId)).get()!
    .roastDate;
}

describe('another brew method', () => {
  const coldBrew = (brewedAt: number): ShotInput => {
    const brewerId = addGear(
      db,
      ids.userId,
      { kind: 'brewer', name: 'Mason jar', spec: { type: 'jar' } },
      T0
    );
    const start = methodStart('cold_brew');
    return shotAt(brewedAt, {
      machineId: brewerId,
      basketId: null,
      routineId: null,
      grind: 3000,
      dose: start.dose,
      setup: { features: start.features, routine: null },
      yield: null,
      time: null
    });
  };

  it('a Journal row carries its method, water and steep time; espresso has neither', () => {
    save(shotAt(T0));
    save(coldBrew(T0 + MINUTE));
    const [cold, espresso] = loadJournal(db, ids.userId, {}, T0 + DAY).shots;
    expect(cold).toMatchObject({ method: 'cold_brew', water: 800000, steep: 18000 });
    expect(espresso).toMatchObject({ method: 'espresso', water: null, steep: null });
  });

  it("a first cold brew's recipe tag compares only with the bean's earlier cold brews", () => {
    save(shotAt(T0));
    const first = coldBrew(T0 + MINUTE);
    save(first);
    expect(loadShotDetail(db, ids.userId, first.id)!.recipeTag).toEqual({
      kind: 'new',
      changes: []
    });
  });

  it('the shot detail carries them too', () => {
    const input = coldBrew(T0);
    save(input);
    expect(loadShotDetail(db, ids.userId, input.id)).toMatchObject({
      method: 'cold_brew',
      water: 800000,
      steep: 18000,
      yield: null,
      time: null
    });
  });
});
