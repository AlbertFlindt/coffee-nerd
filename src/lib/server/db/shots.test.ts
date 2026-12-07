import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { openDatabase, type Db } from './client';
import { newId } from './ids';
import { addGear } from './gear';
import { methodStart } from '../../domain/method';
import { recipeFingerprint } from '../../domain/fingerprint';
import { insertBuiltInTags } from './built-in-tags';
import { appState, bean, gear, prepStep, recipe, shot, shotTag, tag, user } from './schema';
import { REFERENCE, seedReferenceSetup, type SeededIds } from './seed';
import {
  clearBrewNext,
  deleteShot,
  editShot,
  rateShot,
  reopenAutoFinishedBean,
  saveShot,
  saveFormShot,
  ShotRejected,
  type ShotInput
} from './shots';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-shots-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 9, 17, 6, 0);
const MINUTE = 60_000;
let db: Db;
let ids: SeededIds;
let counter = 0;

beforeEach(() => {
  db = openDatabase(join(dir, `shots-${counter++}.db`));
  ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
});

function input(overrides: Partial<ShotInput> = {}, minutes = 1): ShotInput {
  const now = T0 + minutes * MINUTE;
  return {
    id: newId(now),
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
    taste: { score: null, balance: null, body: null, sweetness: null, aftertaste: null },
    tagIds: [],
    notes: null,
    brewedAt: now,
    ...overrides
  };
}

const save = (shotInput: ShotInput, now = shotInput.brewedAt) =>
  saveShot(db, ids.userId, shotInput, now);
const recipeCount = () => db.select().from(recipe).all().length;

describe('saveShot', () => {
  it('a dose within 0.2 g reuses the recipe; the shot keeps its own dose', () => {
    const first = save(input({}, 1));
    const second = save(input({ dose: 18100 }, 2));
    expect(second).toMatchObject({ recipeId: first.recipeId, newRecipe: false });
    const third = save(input({ dose: 18300 }, 3));
    expect(third).toMatchObject({ newRecipe: true });
    // 18.2 g is within reach of both 18.0 g and 18.3 g: the closest wins.
    const fourth = save(input({ dose: 18200 }, 4));
    expect(fourth.status === 'saved' && fourth.recipeId).toBe(third.recipeId);
    const doses = db
      .select({ dose: shot.dose })
      .from(shot)
      .orderBy(shot.brewedAt)
      .all()
      .map((r) => r.dose);
    expect(doses).toEqual([18000, 18100, 18300, 18200]);
    expect(
      db
        .select({ dose: recipe.dose })
        .from(recipe)
        .all()
        .map((r) => r.dose)
    ).toEqual([18000, 18300]);
  });

  it('equally close doses go to the recipe brewed most recently', () => {
    const older = save(input({ dose: 18000 }, 1));
    const newer = save(input({ dose: 18400 }, 2));
    const tie = save(input({ dose: 18200 }, 3));
    expect(tie.status === 'saved' && tie.recipeId).toBe(newer.status === 'saved' && newer.recipeId);
    save(input({ dose: 18000 }, 4));
    const again = save(input({ dose: 18200 }, 5));
    expect(again.status === 'saved' && again.recipeId).toBe(
      older.status === 'saved' && older.recipeId
    );
  });

  it('the first shot creates its recipe; the same values reuse it', () => {
    const first = save(input({}, 1));
    expect(first).toMatchObject({ status: 'saved', recipeShotCount: 1, newRecipe: true });
    const second = save(input({}, 2));
    expect(second).toMatchObject({ status: 'saved', recipeId: first.recipeId, recipeShotCount: 2 });
    expect(recipeCount()).toBe(1);
  });

  it('going back to an earlier grind reuses that recipe', () => {
    const at16 = save(input({ grind: 1600 }, 1));
    const at15 = save(input({ grind: 1500 }, 2));
    const back = save(input({ grind: 1600 }, 3));
    expect(at15.recipeId).not.toBe(at16.recipeId);
    expect(back).toMatchObject({ recipeId: at16.recipeId, recipeShotCount: 2, newRecipe: false });
  });

  it('renaming a feature label does not make a new recipe', () => {
    const first = save(input({}, 1));
    const renamed = input({}, 2);
    renamed.setup.features = {
      ...renamed.setup.features,
      temperature: { label: 'Brew temperature', unit: '°C', on: true, value: 93000 }
    };
    expect(save(renamed).recipeId).toBe(first.recipeId);
  });

  it('the server recomputes the fingerprint and stores the recipe values', () => {
    const { recipeId } = save(input({ grind: 1700 }, 1));
    const stored = db.select().from(recipe).where(eq(recipe.id, recipeId)).get()!;
    expect(stored).toMatchObject({ grind: 1700, dose: 18000, method: 'espresso' });
    expect(stored.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('saving the same shot twice changes nothing', () => {
    const shotInput = input({}, 1);
    save(shotInput);
    const again = save({ ...shotInput, grind: 1900 });
    expect(again.status).toBe('duplicate');
    expect(db.select().from(shot).all()).toHaveLength(1);
    expect(recipeCount()).toBe(1);
  });

  it('saving the form again with a shot the server already has updates that shot, keeping its brew time', () => {
    const first = input({}, 1);
    save(first);
    // The app closed before the answer came; the draft opens with the same id and is saved again.
    const again = saveFormShot(
      db,
      ids.userId,
      { ...first, time: 31000, brewedAt: T0 + 9 * MINUTE },
      T0 + 9 * MINUTE
    );
    expect(again.status).toBe('saved');
    const shots = db.select().from(shot).all();
    expect(shots).toHaveLength(1);
    expect(shots[0]).toMatchObject({ time: 31000, brewedAt: first.brewedAt });
  });

  it('saving the form again with a dose that now uses up the bag finishes the bean', () => {
    db.update(bean).set({ bagWeight: 35800 }).where(eq(bean.id, ids.beanId)).run();
    save(input({}, 1));
    const second = input({ dose: 17500 }, 2);
    expect(save(second).autoFinished).toBe(false);
    const again = saveFormShot(db, ids.userId, { ...second, dose: 17800 }, T0 + 3 * MINUTE);
    expect(again.autoFinished).toBe(true);
    expect(db.select().from(bean).where(eq(bean.id, ids.beanId)).get()).toMatchObject({
      status: 'finished',
      finishedAutomatically: true
    });
  });

  it("saving the form with another account's shot id is refused", () => {
    const first = input({}, 1);
    save(first);
    const other = newId(T0);
    db.insert(user)
      .values({
        id: other,
        name: 'Other',
        nameKey: 'other',
        passwordHash: 'x',
        createdAt: T0,
        updatedAt: T0
      })
      .run();
    expect(() => saveFormShot(db, other, first, T0 + MINUTE)).toThrow(ShotRejected);
  });

  it('taste is stored as given; not rated stays empty, never 0', () => {
    const { shotId } = save(input({}, 1));
    expect(db.select().from(shot).where(eq(shot.id, shotId)).get()).toMatchObject({
      score: null,
      balance: null,
      body: null
    });
    const rated = save(
      input({ taste: { score: 8, balance: -2, body: 6, sweetness: null, aftertaste: null } }, 2)
    );
    expect(db.select().from(shot).where(eq(shot.id, rated.shotId)).get()).toMatchObject({
      score: 8,
      balance: -2,
      body: 6,
      sweetness: null
    });
  });

  it('flavor notes are linked to the shot', () => {
    const [berry, caramel] = db.select().from(tag).limit(2).all();
    const { shotId } = save(input({ tagIds: [berry.id, caramel.id] }, 1));
    expect(
      db
        .select()
        .from(shotTag)
        .where(eq(shotTag.shotId, shotId))
        .all()
        .map((row) => row.tagId)
        .sort()
    ).toEqual([berry.id, caramel.id].sort());
  });

  it('saving a shot clears Brew next', () => {
    const { recipeId } = save(input({}, 1));
    db.update(appState).set({ brewNextRecipeId: recipeId }).run();
    save(input({}, 2));
    expect(db.select().from(appState).get()?.brewNextRecipeId).toBeNull();
  });

  it('the bean finishes automatically when a shot uses up the bag', () => {
    db.update(bean).set({ bagWeight: 36000 }).where(eq(bean.id, ids.beanId)).run();
    expect(save(input({}, 1)).autoFinished).toBe(false);
    expect(save(input({}, 2)).autoFinished).toBe(true);
    expect(db.select().from(bean).get()).toMatchObject({
      status: 'finished',
      finishedAutomatically: true,
      finishedAt: T0 + 2 * MINUTE
    });
  });

  it('after reopening, the next shot does not finish the bean again', () => {
    db.update(bean).set({ bagWeight: 36000 }).where(eq(bean.id, ids.beanId)).run();
    save(input({}, 1));
    save(input({}, 2));
    db.update(bean).set({ status: 'open', finishedAt: null, finishedAutomatically: false }).run();
    expect(save(input({}, 3)).autoFinished).toBe(false);
    expect(db.select().from(bean).get()?.status).toBe('open');
  });

  it('a shot is saved with an empty time and yield, stored as not set', () => {
    const { shotId } = save(input({ time: null, yield: null }, 1));
    expect(db.select().from(shot).where(eq(shot.id, shotId)).get()).toMatchObject({
      time: null,
      yield: null
    });
  });

  it('saving a shot makes its bean the current bean', () => {
    db.update(appState).set({ currentBeanId: null }).run();
    save(input({}, 1));
    expect(db.select().from(appState).get()?.currentBeanId).toBe(ids.beanId);
  });

  it('a note added on the Tasting tab is created in "Other" when the shot is saved', () => {
    const { shotId } = save(input({ newTagNames: [' Blood orange '] }, 1));
    const created = db.select().from(tag).where(eq(tag.name, 'Blood orange')).get();
    expect(created).toMatchObject({ family: 'other', builtIn: false, ownerId: ids.userId });
    expect(db.select().from(shotTag).where(eq(shotTag.shotId, shotId)).all()).toEqual([
      { shotId, tagId: created!.id }
    ]);
  });

  it('an added note that already exists (ignoring case) is reused, not duplicated', () => {
    const berry = db.select().from(tag).where(eq(tag.name, 'Berry')).get()!;
    const { shotId } = save(input({ tagIds: [berry.id], newTagNames: ['berry', 'BERRY'] }, 1));
    expect(
      db
        .select()
        .from(tag)
        .where(sql`lower(${tag.name}) = 'berry'`)
        .all()
    ).toHaveLength(1);
    expect(db.select().from(shotTag).where(eq(shotTag.shotId, shotId)).all()).toEqual([
      { shotId, tagId: berry.id }
    ]);
  });

  it('a rejected shot leaves no new note behind', () => {
    expect(() => save(input({ dose: 0, newTagNames: ['Blood orange'] }))).toThrow(ShotRejected);
    expect(db.select().from(tag).where(eq(tag.name, 'Blood orange')).get()).toBeUndefined();
  });

  it('Undo reopens a bean that a shot finished automatically', () => {
    db.update(bean).set({ bagWeight: 18000 }).where(eq(bean.id, ids.beanId)).run();
    expect(save(input({}, 1)).autoFinished).toBe(true);
    expect(reopenAutoFinishedBean(db, ids.userId, ids.beanId, T0 + 2 * MINUTE)).toBe(true);
    expect(db.select().from(bean).get()).toMatchObject({
      status: 'open',
      finishedAt: null,
      finishedAutomatically: false
    });
  });

  it('Undo does not reopen a bean that was finished by hand, or another account’s', () => {
    db.update(bean)
      .set({ status: 'finished', finishedAt: T0 })
      .where(eq(bean.id, ids.beanId))
      .run();
    expect(reopenAutoFinishedBean(db, ids.userId, ids.beanId, T0)).toBe(false);
    const other = seedOtherAccount();
    expect(reopenAutoFinishedBean(db, other.userId, ids.beanId, T0)).toBe(false);
    expect(db.select().from(bean).where(eq(bean.id, ids.beanId)).get()?.status).toBe('finished');
  });

  it('"Use last shot recipe" clears the Brew next mark', () => {
    const { recipeId } = save(input({}, 1));
    db.update(appState).set({ brewNextRecipeId: recipeId }).run();
    clearBrewNext(db, ids.userId, T0 + 2 * MINUTE);
    expect(db.select().from(appState).get()?.brewNextRecipeId).toBeNull();
  });

  describe('rejects invalid shots without writing anything', () => {
    const rejects = (shotInput: ShotInput, problem: RegExp) => {
      expect(() => save(shotInput)).toThrow(ShotRejected);
      expect(() => save(shotInput)).toThrow(problem);
      expect(db.select().from(shot).all()).toHaveLength(0);
      expect(recipeCount()).toBe(0);
    };

    it('a score outside 0–10', () => {
      rejects(
        input({
          taste: { score: 11, balance: null, body: null, sweetness: null, aftertaste: null }
        }),
        /taste/
      );
    });

    it('a setup that does not fit the machine', () => {
      const bad = input();
      bad.setup.features = {
        ...bad.setup.features,
        temperature: { label: 'Temperature', on: false }
      };
      rejects(bad, /setup/);
    });

    it('a step value that does not fit its step', () => {
      const bad = input();
      bad.setup.routine!.steps[1] = { ...bad.setup.routine!.steps[1], value: 5000 };
      rejects(bad, /routine/);
    });

    it('puck prep that does not match the routine', () => {
      rejects(input({ routineId: null }), /routine/);
    });

    it('gear of the wrong kind', () => {
      rejects(input({ grinderId: ids.machineId }), /grinder/);
    });

    it('a setup that is not a setup at all', () => {
      rejects(input({ setup: null as never }), /setup/);
      rejects(input({ setup: { features: {}, routine: { name: 'Broken' } } as never }), /setup/);
    });

    it('a dose that is not a positive whole number of thousandths', () => {
      rejects(input({ dose: 0 }), /dose/);
      rejects(input({ grind: 1.5 }), /grind/);
    });
  });

  it('a failure part way through a save rolls everything back', () => {
    db.run(
      sql`CREATE TRIGGER fail_tags BEFORE INSERT ON shot_tag BEGIN SELECT RAISE(ABORT, 'boom'); END`
    );
    const [berry] = db.select().from(tag).limit(1).all();
    expect(() => save(input({ tagIds: [berry.id] }))).toThrow(/boom/);
    expect(db.select().from(shot).all()).toHaveLength(0);
    expect(recipeCount()).toBe(0);
  });

  it('only the checked setup is stored in the recipe, never extra fields', () => {
    const extra = input();
    (extra.setup as Record<string, unknown>).injected = 'not part of a setup';
    const { recipeId } = save(extra);
    expect(db.select().from(recipe).where(eq(recipe.id, recipeId)).get()?.setup).not.toHaveProperty(
      'injected'
    );
  });

  it('another account’s bean, gear or tags cannot be used, and their rows stay untouched', () => {
    const other = seedOtherAccount();
    expect(() => save(input({ beanId: other.beanId }))).toThrow(/bean/);
    expect(() => save(input({ machineId: other.machineId }))).toThrow(/machine/);
    const otherTag = db.select().from(tag).where(eq(tag.ownerId, other.userId)).get()!;
    expect(() => save(input({ tagIds: [otherTag.id] }))).toThrow(/tag/);
    expect(db.select().from(shot).all()).toHaveLength(0);
  });
});

describe('editShot', () => {
  it('an earlier shot keeps the step value it was brewed with, even out of today’s range', () => {
    const wdt30 = input({}, 1);
    wdt30.setup.routine!.steps[0].value = 30000;
    const { shotId } = save(wdt30);
    db.update(prepStep)
      .set({ setting: { kind: 'seconds', step: 1000, min: 0, max: 25000, startsAt: 20000 } })
      .where(eq(prepStep.id, ids.stepIds[0]))
      .run();
    const rated = { ...wdt30, taste: { ...wdt30.taste, score: 8 } };
    expect(() => editShot(db, ids.userId, shotId, rated, T0)).not.toThrow();
    // A new value outside the range is still refused.
    const moved = structuredClone(rated);
    moved.setup.routine!.steps[0].value = 40000;
    expect(() => editShot(db, ids.userId, shotId, moved, T0)).toThrow(ShotRejected);
    // And a new shot with 30 s is refused too.
    expect(() => save(input({ setup: wdt30.setup }, 2))).toThrow(ShotRejected);
  });

  it('a shot can move to an open bean, not to a finished one; its own finished bean stays fine', () => {
    const { shotId } = save(input({}, 1));
    const other = newId(T0);
    db.insert(bean)
      .values({
        id: other,
        ownerId: ids.userId,
        name: 'Kiambu AA',
        roastDate: '2026-10-01',
        status: 'finished',
        createdAt: T0,
        updatedAt: T0
      })
      .run();
    const moveTo = (beanId: string) =>
      editShot(db, ids.userId, shotId, { ...input({ beanId }, 1), id: shotId }, T0);
    expect(() => moveTo(other)).toThrow(ShotRejected);
    db.update(bean).set({ status: 'finished' }).where(eq(bean.id, ids.beanId)).run();
    expect(moveTo(ids.beanId).status).toBe('saved');
    db.update(bean).set({ status: 'open' }).where(eq(bean.id, other)).run();
    expect(moveTo(other).status).toBe('saved');
  });

  it('editing a shot that moves it to a new recipe removes the recipe left without shots', () => {
    const first = save(input({ grind: 1600 }, 1));
    const { shotId, recipeId } = save(input({ grind: 1500 }, 2));
    const edited = editShot(
      db,
      ids.userId,
      shotId,
      { ...input({ grind: 1600 }, 2), id: shotId },
      T0
    );
    expect(edited).toMatchObject({ recipeId: first.recipeId, recipeShotCount: 2 });
    expect(db.select().from(recipe).where(eq(recipe.id, recipeId)).get()).toBeUndefined();
    expect(recipeCount()).toBe(1);
  });

  it('a recipe left without shots is kept when it is marked Brew next', () => {
    const { shotId, recipeId } = save(input({ grind: 1500 }, 1));
    db.update(appState).set({ brewNextRecipeId: recipeId }).run();
    editShot(db, ids.userId, shotId, { ...input({ grind: 1700 }, 1), id: shotId }, T0);
    expect(db.select().from(recipe).where(eq(recipe.id, recipeId)).get()).toBeDefined();
    expect(db.select().from(appState).get()?.brewNextRecipeId).toBe(recipeId);
  });

  it('editing result and taste keeps the recipe and replaces the flavor notes', () => {
    const [berry, caramel] = db.select().from(tag).limit(2).all();
    const shotInput = input({ tagIds: [berry.id] }, 1);
    const { recipeId } = save(shotInput);
    const edited = editShot(
      db,
      ids.userId,
      shotInput.id,
      {
        ...shotInput,
        yield: 38500,
        taste: { ...shotInput.taste, score: 7 },
        tagIds: [caramel.id]
      },
      T0
    );
    expect(edited.recipeId).toBe(recipeId);
    expect(db.select().from(shot).get()).toMatchObject({ yield: 38500, score: 7 });
    expect(
      db
        .select()
        .from(shotTag)
        .all()
        .map((row) => row.tagId)
    ).toEqual([caramel.id]);
  });

  it('a recipe that still has other shots stays when one of them moves away', () => {
    const first = save(input({ grind: 1600 }, 1));
    const second = save(input({ grind: 1600 }, 2));
    editShot(
      db,
      ids.userId,
      second.shotId,
      { ...input({ grind: 1500 }, 2), id: second.shotId },
      T0
    );
    expect(db.select().from(recipe).where(eq(recipe.id, first.recipeId)).get()).toBeDefined();
    expect(recipeCount()).toBe(2);
  });

  it('a rejected edit changes nothing', () => {
    const [berry] = db.select().from(tag).limit(1).all();
    const shotInput = input({ tagIds: [berry.id] }, 1);
    const { recipeId } = save(shotInput);
    const bad = {
      ...shotInput,
      grind: 1500,
      taste: { ...shotInput.taste, score: 11 },
      tagIds: []
    };
    expect(() => editShot(db, ids.userId, shotInput.id, bad, T0)).toThrow(ShotRejected);
    expect(db.select().from(shot).get()).toMatchObject({ recipeId, score: null });
    expect(db.select().from(shotTag).all()).toHaveLength(1);
    expect(recipeCount()).toBe(1);
  });

  it('editing a shot onto another bean moves it to that bean’s recipe', () => {
    const otherBeanId = newId(T0 + 5);
    db.insert(bean)
      .values({
        id: otherBeanId,
        ownerId: ids.userId,
        name: 'Kiambu AA',
        roastDate: '2026-10-13',
        createdAt: T0,
        updatedAt: T0
      })
      .run();
    const { shotId, recipeId } = save(input({}, 1));
    const edited = editShot(
      db,
      ids.userId,
      shotId,
      { ...input({ beanId: otherBeanId }, 1), id: shotId },
      T0
    );
    expect(edited.recipeId).not.toBe(recipeId);
    expect(db.select().from(recipe).where(eq(recipe.id, edited.recipeId)).get()?.beanId).toBe(
      otherBeanId
    );
    expect(db.select().from(recipe).where(eq(recipe.id, recipeId)).get()).toBeUndefined();
  });

  it('a shot of another account cannot be edited', () => {
    const { shotId } = save(input({}, 1));
    const other = seedOtherAccount();
    expect(() => editShot(db, other.userId, shotId, input({}, 1), T0)).toThrow(/shot/);
  });
});

/** A second account in the same database, with its own bean, machine and tags. */
function seedOtherAccount() {
  const now = T0 + 1000;
  const stamps = { createdAt: now, updatedAt: now };
  const userId = newId(now);
  db.insert(user)
    .values({ id: userId, name: 'Other', nameKey: 'other', passwordHash: 'x', ...stamps })
    .run();
  insertBuiltInTags(db, userId, now);
  const machineId = newId(now);
  db.insert(gear)
    .values({
      id: machineId,
      ownerId: userId,
      kind: 'machine',
      name: 'Other machine',
      spec: REFERENCE.machine.spec,
      ...stamps
    })
    .run();
  const beanId = newId(now);
  db.insert(bean)
    .values({ id: beanId, ownerId: userId, name: 'Other bean', roastDate: '2026-10-01', ...stamps })
    .run();
  return { userId, machineId, beanId };
}

describe('rateShot', () => {
  it('sets the score of an unrated shot and nothing else', () => {
    const shotId = save(input({ notes: 'thin' }, 1)).shotId;
    expect(rateShot(db, ids.userId, shotId, 7, T0 + 5 * MINUTE)).toBe(true);
    const row = db.select().from(shot).where(eq(shot.id, shotId)).get()!;
    expect(row).toMatchObject({
      score: 7,
      balance: null,
      notes: 'thin',
      updatedAt: T0 + 5 * MINUTE
    });
  });

  it('only whole scores from 0 to 10', () => {
    const shotId = save(input({}, 1)).shotId;
    for (const score of [-1, 11, 7.5, NaN])
      expect(() => rateShot(db, ids.userId, shotId, score, T0)).toThrow(ShotRejected);
    expect(db.select().from(shot).where(eq(shot.id, shotId)).get()!.score).toBeNull();
  });

  it('another user’s shot, or an unknown one, is left alone', () => {
    const shotId = save(input({}, 1)).shotId;
    expect(rateShot(db, 'someone-else', shotId, 7, T0)).toBe(false);
    expect(rateShot(db, ids.userId, 'nope', 7, T0)).toBe(false);
    expect(db.select().from(shot).where(eq(shot.id, shotId)).get()!.score).toBeNull();
  });
});

describe('deleteShot', () => {
  it('removes the shot and its flavor notes; a recipe left without shots goes too', () => {
    const berry = db.select().from(tag).where(eq(tag.name, 'Berry')).get()!;
    const kept = save(input({}, 1));
    const { shotId, recipeId } = save(input({ grind: 1500, tagIds: [berry.id] }, 2));
    expect(deleteShot(db, ids.userId, shotId)).toBe(true);
    expect(db.select().from(shot).where(eq(shot.id, shotId)).get()).toBeUndefined();
    expect(db.select().from(shotTag).where(eq(shotTag.shotId, shotId)).all()).toEqual([]);
    expect(db.select().from(recipe).where(eq(recipe.id, recipeId)).get()).toBeUndefined();
    expect(db.select().from(recipe).where(eq(recipe.id, kept.recipeId)).get()).toBeDefined();
  });

  it('a recipe that still has shots, or is marked Brew next, stays', () => {
    const first = save(input({}, 1));
    const second = save(input({}, 2));
    deleteShot(db, ids.userId, second.shotId);
    expect(db.select().from(recipe).where(eq(recipe.id, first.recipeId)).get()).toBeDefined();
    const lone = save(input({ grind: 1500 }, 3));
    db.update(appState).set({ brewNextRecipeId: lone.recipeId }).run();
    deleteShot(db, ids.userId, lone.shotId);
    expect(db.select().from(recipe).where(eq(recipe.id, lone.recipeId)).get()).toBeDefined();
  });

  it('another user’s shot, or an unknown one, is left alone', () => {
    const { shotId } = save(input({}, 1));
    expect(deleteShot(db, 'someone-else', shotId)).toBe(false);
    expect(deleteShot(db, ids.userId, 'nope')).toBe(false);
    expect(db.select().from(shot).where(eq(shot.id, shotId)).get()).toBeDefined();
  });
});

describe('a cold brew', () => {
  const coldBrew = (overrides: Partial<ShotInput> = {}, minutes = 1): ShotInput => {
    const brewerId = addGear(
      db,
      ids.userId,
      { kind: 'brewer', name: 'Jar', spec: { type: 'jar' } },
      T0
    );
    const start = methodStart('cold_brew');
    return input(
      {
        machineId: brewerId,
        basketId: null,
        routineId: null,
        grind: 3000,
        dose: start.dose,
        setup: { features: start.features, routine: null },
        yield: null,
        time: null,
        ...overrides
      },
      minutes
    );
  };

  it('is saved on a cold brew recipe, the brewer in the brewer slot', () => {
    const shotInput = coldBrew();
    const { recipeId } = save(shotInput);
    const stored = db.select().from(recipe).where(eq(recipe.id, recipeId)).get()!;
    expect(stored).toMatchObject({ method: 'cold_brew', machineId: shotInput.machineId });
    expect(stored.fingerprint).toBe(
      recipeFingerprint({ ...shotInput, method: 'cold_brew', setup: stored.setup })
    );
  });

  it('needs its water and steep time', () => {
    const { features } = methodStart('cold_brew');
    const withoutWater = { ...features, water: { label: 'Water', unit: 'g', on: true } };
    expect(() => save(coldBrew({ setup: { features: withoutWater, routine: null } }))).toThrow(
      ShotRejected
    );
  });

  it('takes no basket', () => {
    expect(() => save(coldBrew({ basketId: ids.basketId }))).toThrow(ShotRejected);
    expect(recipeCount()).toBe(0);
  });

  it('keeps its brew prep routine in its recipe, as espresso keeps its puck prep', () => {
    const routine = input().setup.routine;
    const { recipeId } = save(
      coldBrew({
        routineId: ids.routineId,
        setup: { features: methodStart('cold_brew').features, routine }
      })
    );
    const stored = db.select().from(recipe).where(eq(recipe.id, recipeId)).get()!;
    expect(stored).toMatchObject({ method: 'cold_brew', routineId: ids.routineId });
    expect(stored.setup.routine?.steps).toHaveLength(routine!.steps.length);
  });

  it('refuses a machine feature, like the temperature of an espresso', () => {
    const { features } = methodStart('cold_brew');
    expect(() =>
      save(
        coldBrew({ setup: { features: { ...features, ...REFERENCE.myFeatures }, routine: null } })
      )
    ).toThrow(ShotRejected);
  });
});

describe('a pour over', () => {
  let dripperId: string;
  beforeEach(() => {
    dripperId = addGear(
      db,
      ids.userId,
      { kind: 'dripper', name: 'V60', spec: { type: 'cone' } },
      T0
    );
  });
  const pourOver = (overrides: Partial<ShotInput> = {}, minutes = 1): ShotInput => {
    const start = methodStart('pour_over');
    return input(
      {
        machineId: dripperId,
        basketId: null,
        routineId: null,
        grind: 2200,
        dose: start.dose,
        setup: { features: start.features, routine: null },
        yield: null,
        time: 180000,
        ...overrides
      },
      minutes
    );
  };
  const addFilter = (name = 'Hario paper', material: 'paper' | 'metal' = 'paper') =>
    addGear(db, ids.userId, { kind: 'filter', name, spec: { material } }, T0);

  it('is saved on a pour over recipe, with its filter and its total time', () => {
    const filterId = addFilter();
    const { recipeId, shotId } = save(pourOver({ basketId: filterId }));
    const stored = db.select().from(recipe).where(eq(recipe.id, recipeId)).get()!;
    expect(stored).toMatchObject({ method: 'pour_over', basketId: filterId });
    expect(db.select().from(shot).where(eq(shot.id, shotId)).get()!.time).toBe(180000);
  });

  it('takes a filter, never a basket; an espresso never a filter', () => {
    expect(() => save(pourOver({ basketId: ids.basketId }))).toThrow(ShotRejected);
    expect(() => save(input({ basketId: addFilter() }))).toThrow(ShotRejected);
    expect(recipeCount()).toBe(0);
  });

  it('the same pour over reuses its recipe; another filter is a new one', () => {
    const paper = addFilter();
    const metal = addFilter('Kone', 'metal');
    const first = save(pourOver({ basketId: paper }, 1));
    expect(save(pourOver({ basketId: paper }, 2)).recipeId).toBe(first.recipeId);
    expect(save(pourOver({ basketId: metal }, 3)).recipeId).not.toBe(first.recipeId);
  });
});
