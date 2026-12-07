import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readImport } from '../../domain/import';
import { addAccount } from '../auth/account';
import { offlinePages } from '../offline-pages';
import { firstStep, skipBasketStep } from '../first-run';
import { loadInsights } from '../insights/insights';
import { receiveQueued } from '../queue';
import { archivedCount, loadArchived, restoreArchived } from './archived';
import {
  addBean,
  beanHasShots,
  deleteBean,
  finishBean,
  loadBeanDetail,
  loadBeanForm,
  loadBeans,
  rebuyChoices,
  rebuyFields,
  reopenBean,
  toggleBrewNext,
  updateBean
} from './beans';
import { openDatabase, type Db } from './client';
import { exportEverything, exportShotRows } from './export';
import {
  addGear,
  archiveGear,
  loadGear,
  loadGearPage,
  loadLibrary,
  loadMachineSizes,
  saveGear,
  usedFeatureKeys
} from './gear';
import { chooseHomeBean, chooseHomeGraph, homeBeans, loadHome } from './home';
import { importEverything, isJournalEmpty, mergeEverything, OTHER_ACCOUNT } from './import';
import { newId } from './ids';
import { loadJournal, loadShotDetail } from './journal';
import { loadMySetupForm, saveMySetup } from './my-setup';
import {
  addRoutine,
  addStep,
  archiveRoutine,
  deleteRoutine,
  loadBrewPrep,
  loadRoutine,
  removeStep,
  saveRoutine,
  saveStep as savePrepStep,
  useForNewShots
} from './brew-prep';
import { appState, bean, gear, prepStep, recipe, routine, shot, shotTag, tag } from './schema';
import { REFERENCE, seedReferenceSetup, type SeededIds } from './seed';
import { seedShotHistory } from './seed-history';
import { loadSettings, saveStep } from './settings';
import { loadEditShotForm, loadShotForm } from './shot-form';
import {
  clearBrewNext,
  deleteShot,
  editShot,
  rateShot,
  reopenAutoFinishedBean,
  saveFormShot,
  saveShot,
  type ShotInput
} from './shots';
import { addTag, keepBoth, loadTags, mergeTag, removeTag, saveTag } from './tags';

// Every journal is private (docs/SPEC.md §3, `user`): with two accounts on one server, every repository
// function called as one account with the other's ids (UUIDv7, so they can be guessed) refuses, changes
// nothing of the other journal and shows nothing of it.
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-privacy-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 6, 9, 0);
let db: Db;
let demo: SeededIds;
/** Demo's rows, by kind: everything Bea tries to reach. */
let theirs: {
  shotId: string;
  recipeId: string;
  tagId: string;
  usedTagId: string;
  archivedGearId: string;
  beanIds: string[];
  beanNames: string[];
  ids: Set<string>;
};
/** Bea's own journal: a setup, a bean and a shot, to mix with Demo's ids. */
let bea: {
  id: string;
  machineId: string;
  grinderId: string;
  basketId: string;
  stepIds: string[];
  routineId: string;
  beanId: string;
  shotId: string;
  tagId: string;
};

function shotInput(owner: typeof bea, overrides: Partial<ShotInput> = {}): ShotInput {
  return {
    id: newId(NOW),
    beanId: owner.beanId,
    machineId: owner.machineId,
    grinderId: owner.grinderId,
    basketId: owner.basketId,
    routineId: owner.routineId,
    grind: 1600,
    dose: 18000,
    setup: {
      features: { ...REFERENCE.myFeatures },
      routine: {
        name: 'Daily routine',
        steps: [
          { stepId: owner.stepIds[0], name: 'WDT', unit: 's', value: 20000 },
          { stepId: owner.stepIds[1], name: 'Distributor', value: null },
          { stepId: owner.stepIds[2], name: 'Tamp', unit: 'kg', value: 15000 },
          { stepId: owner.stepIds[3], name: 'Puck screen', value: null }
        ]
      }
    },
    yield: 36000,
    time: 28000,
    taste: { score: 7, balance: null, body: null, sweetness: null, aftertaste: null },
    tagIds: [owner.tagId],
    notes: 'Bea’s own note',
    brewedAt: NOW - DAY,
    ...overrides
  };
}

/** Bea's journal, made the way the app makes it: through the repository functions. */
async function beaJournal() {
  const { id } = await addAccount(db, { name: 'Bea', timeZone: 'Europe/Copenhagen' }, NOW);
  const machineId = addGear(db, id, { kind: 'machine', ...REFERENCE.machine }, NOW);
  const grinderId = addGear(db, id, { kind: 'grinder', ...REFERENCE.grinder }, NOW);
  const basketId = addGear(db, id, { kind: 'basket', spec: REFERENCE.basket.spec }, NOW);
  const stepIds = REFERENCE.steps.map((step) => addStep(db, id, step, NOW));
  const routineId = addRoutine(
    db,
    id,
    {
      name: 'Daily routine',
      steps: REFERENCE.steps.map((step, i) => ({
        stepId: stepIds[i],
        value: step.setting.kind === 'none' ? null : step.setting.startsAt
      }))
    },
    NOW
  );
  saveMySetup(
    db,
    id,
    {
      machineId,
      grinderId,
      basketId,
      routineId,
      grind: 1600,
      dose: 18000,
      yield: 36000,
      features: REFERENCE.myFeatures
    },
    NOW
  );
  const beanId = addBean(
    db,
    id,
    {
      name: 'Bea’s Kenya',
      roaster: null,
      countryCode: 'KE',
      region: null,
      variety: null,
      process: 'washed',
      altitudeMinM: null,
      altitudeMaxM: null,
      roastLevel: 'light',
      roastDate: '2026-11-30',
      bagWeight: 250000,
      rebuyOfId: null
    },
    NOW
  );
  const tagId = db
    .select({ id: tag.id })
    .from(tag)
    .where(and(eq(tag.ownerId, id), eq(tag.name, 'Berry')))
    .get()!.id;
  bea = { id, machineId, grinderId, basketId, stepIds, routineId, beanId, shotId: '', tagId };
  bea.shotId = saveShot(db, id, shotInput(bea), NOW).shotId;
}

/** Every row of the database except sessions and Bea's own: what Bea must never change. */
function othersRows(): Record<string, unknown[]> {
  const tables = db.$client
    .prepare(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' and name != 'session' order by name"
    )
    .all() as { name: string }[];
  const rows: Record<string, unknown[]> = {};
  for (const { name } of tables) {
    const columns = (
      db.$client.prepare(`pragma table_info(${name})`).all() as { name: string }[]
    ).map((c) => c.name);
    const owner = ['owner_id', 'user_id'].find((c) => columns.includes(c));
    const where =
      name === 'user'
        ? 'where id != ?'
        : owner
          ? `where ${owner} != ?`
          : name === 'shot_tag'
            ? 'where shot_id not in (select id from shot where owner_id = ?)'
            : '';
    const statement = db.$client.prepare(`select * from ${name} ${where} order by rowid`);
    rows[name] = where ? statement.all(bea.id) : statement.all();
  }
  return rows;
}

/** Refused: thrown, or answered null, false or "not found" without changing anything. */
function refused(attempt: () => unknown): boolean {
  try {
    const result = attempt();
    return result === null || result === false;
  } catch {
    return true;
  }
}

/** What Bea sees: none of Demo's ids or bean names. */
function expectNothingOfTheirs(seen: unknown) {
  const text = JSON.stringify(seen) ?? '';
  for (const id of theirs.ids) expect(text, `shows ${id}`).not.toContain(id);
  for (const name of theirs.beanNames) expect(text, `shows ${name}`).not.toContain(name);
}

let before: Record<string, unknown[]>;

beforeAll(async () => {
  db = openDatabase(join(dir, 'privacy.db'));
  demo = seedReferenceSetup(db, { now: NOW - 200 * DAY, name: 'Demo', passwordHash: 'x' });
  seedShotHistory(db, demo, NOW);
  const archivedGearId = addGear(
    db,
    demo.userId,
    { kind: 'basket', spec: REFERENCE.basket.spec },
    NOW
  );
  archiveGear(db, demo.userId, archivedGearId, NOW);
  await beaJournal();

  const demoShot = db.select().from(shot).where(eq(shot.ownerId, demo.userId)).get()!;
  // Demo's first shot carries a flavor note, so a used note is there to reach for.
  const usedTag = db.select({ id: tag.id }).from(tag).where(eq(tag.ownerId, demo.userId)).get()!;
  db.insert(shotTag).values({ shotId: demoShot.id, tagId: usedTag.id }).run();
  const beans = db.select().from(bean).where(eq(bean.ownerId, demo.userId)).all();
  const ids = new Set<string>([demo.userId]);
  for (const table of [gear, bean, recipe, shot, tag, prepStep, routine])
    for (const row of db
      .select({ id: table.id })
      .from(table)
      .where(eq(table.ownerId, demo.userId))
      .all())
      ids.add(row.id);
  for (const id of [...demo.stepIds, demo.routineId]) ids.add(id);
  theirs = {
    shotId: demoShot.id,
    recipeId: demoShot.recipeId,
    tagId: db.select({ id: tag.id }).from(tag).where(eq(tag.ownerId, demo.userId)).get()!.id,
    usedTagId: usedTag.id,
    archivedGearId,
    beanIds: beans.map((b) => b.id),
    beanNames: [...new Set(beans.flatMap((b) => [b.name, b.roaster ?? '']).filter(Boolean))],
    ids
  };
  before = othersRows();
});

describe('one account never reads another account’s journal', () => {
  it('opening the other account’s rows by id finds nothing', () => {
    for (const beanId of theirs.beanIds) {
      expect(loadBeanForm(db, bea.id, beanId)).toBeNull();
      expect(rebuyFields(db, bea.id, beanId)).toBeNull();
      expect(loadBeanDetail(db, bea.id, beanId, NOW)).toBeNull();
      expect(beanHasShots(db, bea.id, beanId)).toBe(false);
    }
    for (const id of [demo.machineId, demo.grinderId, demo.basketId, theirs.archivedGearId])
      expect(loadGear(db, bea.id, id)).toBeNull();
    expect(loadRoutine(db, bea.id, demo.routineId)).toBeNull();
    expect(loadShotDetail(db, bea.id, theirs.shotId)).toBeNull();
    expect(loadEditShotForm(db, bea.id, theirs.shotId, undefined, NOW)).toBeNull();
    expect(loadEditShotForm(db, bea.id, bea.shotId, demo.beanId, NOW)).not.toBeNull();
    expectNothingOfTheirs(loadEditShotForm(db, bea.id, bea.shotId, demo.beanId, NOW));
  });

  it('every page’s data shows only the account’s own journal, whatever ids are asked for', () => {
    const seen = [
      loadBeans(db, bea.id, NOW),
      rebuyChoices(db, bea.id),
      loadGearPage(db, bea.id),
      loadLibrary(db, bea.id, NOW),
      loadMachineSizes(db, bea.id),
      usedFeatureKeys(db, bea.id),
      loadBrewPrep(db, bea.id),
      loadTags(db, bea.id),
      loadHome(db, bea.id, NOW),
      homeBeans(db, bea.id),
      loadMySetupForm(db, bea.id),
      loadSettings(db, bea.id),
      loadInsights(db, bea.id, NOW),
      loadShotForm(db, bea.id, undefined, NOW),
      loadShotForm(db, bea.id, demo.beanId, NOW),
      loadJournal(db, bea.id, {}, NOW),
      loadJournal(db, bea.id, { beanId: demo.beanId }, NOW),
      loadJournal(db, bea.id, { recipeId: theirs.recipeId }, NOW),
      offlinePages(db, bea.id, NOW),
      exportShotRows(db, bea.id),
      exportEverything(db, bea.id, NOW),
      ...(['gear', 'brew-prep', 'tags'] as const).map((area) => loadArchived(db, bea.id, area))
    ];
    for (const page of seen) expectNothingOfTheirs(page);
    // A filter naming the other account's bean or recipe is no filter of this journal: it shows its own shots.
    const own = loadJournal(db, bea.id, {}, NOW);
    expect(loadJournal(db, bea.id, { beanId: demo.beanId }, NOW)).toEqual(own);
    expect(loadJournal(db, bea.id, { recipeId: theirs.recipeId }, NOW)).toEqual(own);
    expect(archivedCount(db, bea.id, 'gear')).toBe(0);
    expect(exportShotRows(db, bea.id)).toHaveLength(1);
    expect(isJournalEmpty(db, bea.id)).toBe(false);
    expect(firstStep(db, bea.id)).toBeNull();
  });
});

describe('one account never changes another account’s journal', () => {
  it('every change with the other account’s ids is refused', () => {
    const form = loadBeanForm(db, bea.id, bea.beanId)!;
    const beanInput = { ...form, roastDate: form.roastDate ?? '2026-11-30' };
    const attempts: [string, () => unknown][] = [
      // Beans
      ['update their bean', () => updateBean(db, bea.id, demo.beanId, beanInput, NOW)],
      [
        're-buy their bean',
        () => addBean(db, bea.id, { ...beanInput, rebuyOfId: demo.beanId }, NOW)
      ],
      ['finish their bean', () => finishBean(db, bea.id, demo.beanId, NOW)],
      ['reopen their bean', () => reopenBean(db, bea.id, theirs.beanIds.at(-1)!, NOW)],
      ['delete their bean', () => deleteBean(db, bea.id, demo.beanId)],
      [
        'Brew next on their recipe',
        () => toggleBrewNext(db, bea.id, bea.beanId, theirs.recipeId, NOW)
      ],
      [
        'Brew next on their bean',
        () => toggleBrewNext(db, bea.id, demo.beanId, theirs.recipeId, NOW)
      ],
      ['undo their finish', () => reopenAutoFinishedBean(db, bea.id, theirs.beanIds.at(-1)!, NOW)],
      ['Home on their bean', () => chooseHomeBean(db, bea.id, demo.beanId, NOW)],
      // Gear
      [
        'save their machine',
        () => saveGear(db, bea.id, demo.machineId, { kind: 'machine', ...REFERENCE.machine }, NOW)
      ],
      [
        'save their basket',
        () =>
          saveGear(db, bea.id, demo.basketId, { kind: 'basket', spec: REFERENCE.basket.spec }, NOW)
      ],
      ['archive their grinder', () => archiveGear(db, bea.id, demo.grinderId, NOW)],
      ['restore their gear', () => restoreArchived(db, bea.id, 'gear', theirs.archivedGearId, NOW)],
      // Puck prep
      ['save their step', () => savePrepStep(db, bea.id, demo.stepIds[0], REFERENCE.steps[0], NOW)],
      ['remove their step', () => removeStep(db, bea.id, demo.stepIds[1], NOW)],
      ['restore their step', () => restoreArchived(db, bea.id, 'step', demo.stepIds[1], NOW)],
      [
        'a routine of their steps',
        () =>
          addRoutine(
            db,
            bea.id,
            { name: 'Mine', steps: [{ stepId: demo.stepIds[1], value: null }] },
            NOW
          )
      ],
      [
        'save their routine',
        () =>
          saveRoutine(
            db,
            bea.id,
            demo.routineId,
            { name: 'Mine', steps: [{ stepId: bea.stepIds[1], value: null }] },
            NOW
          )
      ],
      ['archive their routine', () => archiveRoutine(db, bea.id, demo.routineId, NOW)],
      ['restore their routine', () => restoreArchived(db, bea.id, 'routine', demo.routineId, NOW)],
      ['use their routine', () => useForNewShots(db, bea.id, demo.routineId, NOW)],
      ['delete their routine', () => deleteRoutine(db, bea.id, demo.routineId)],
      // My setup
      [
        'My setup with their gear',
        () =>
          saveMySetup(
            db,
            bea.id,
            {
              machineId: demo.machineId,
              grinderId: demo.grinderId,
              basketId: null,
              routineId: null,
              grind: 1600,
              dose: 18000,
              yield: null,
              features: {}
            },
            NOW
          )
      ],
      [
        'My setup with their routine',
        () =>
          saveMySetup(
            db,
            bea.id,
            {
              machineId: bea.machineId,
              grinderId: bea.grinderId,
              basketId: null,
              routineId: demo.routineId,
              grind: 1600,
              dose: 18000,
              yield: null,
              features: REFERENCE.myFeatures
            },
            NOW
          )
      ],
      // Tags
      [
        'rename their tag',
        () => saveTag(db, bea.id, theirs.tagId, { name: 'Mine', family: 'other' }, NOW)
      ],
      ['merge their tag into mine', () => mergeTag(db, bea.id, theirs.usedTagId, bea.tagId)],
      ['merge mine into their tag', () => mergeTag(db, bea.id, bea.tagId, theirs.usedTagId)],
      ['remove their tag', () => removeTag(db, bea.id, theirs.usedTagId, NOW)],
      ['restore their tag', () => restoreArchived(db, bea.id, 'tag', theirs.tagId, NOW)],
      ['keep both with their tag', () => keepBoth(db, bea.id, bea.tagId, theirs.tagId)],
      // Shots
      [
        'a shot of their bean',
        () => saveShot(db, bea.id, shotInput(bea, { beanId: demo.beanId }), NOW)
      ],
      [
        'a shot on their machine',
        () => saveShot(db, bea.id, shotInput(bea, { machineId: demo.machineId }), NOW)
      ],
      [
        'a shot on their grinder',
        () => saveShot(db, bea.id, shotInput(bea, { grinderId: demo.grinderId }), NOW)
      ],
      [
        'a shot in their basket',
        () => saveShot(db, bea.id, shotInput(bea, { basketId: demo.basketId }), NOW)
      ],
      [
        'a shot with their routine',
        () => saveShot(db, bea.id, shotInput(bea, { routineId: demo.routineId }), NOW)
      ],
      [
        'a shot with their tag',
        () => saveShot(db, bea.id, shotInput(bea, { tagIds: [theirs.usedTagId] }), NOW)
      ],
      [
        'a shot with their shot’s id',
        () => saveShot(db, bea.id, shotInput(bea, { id: theirs.shotId }), NOW)
      ],
      [
        'the form saving their shot’s id',
        () => saveFormShot(db, bea.id, shotInput(bea, { id: theirs.shotId }), NOW)
      ],
      [
        'edit their shot',
        () => editShot(db, bea.id, theirs.shotId, shotInput(bea, { id: theirs.shotId }), NOW)
      ],
      [
        'move my shot to their bean',
        () =>
          editShot(
            db,
            bea.id,
            bea.shotId,
            shotInput(bea, { id: bea.shotId, beanId: demo.beanId }),
            NOW
          )
      ],
      ['rate their shot', () => rateShot(db, bea.id, theirs.shotId, 3, NOW)],
      ['delete their shot', () => deleteShot(db, bea.id, theirs.shotId)]
    ];
    for (const [name, attempt] of attempts) expect(refused(attempt), name).toBe(true);
  });

  it('the account’s own changes touch only its own rows', () => {
    // Changes without ids reach only the account's own rows.
    clearBrewNext(db, bea.id, NOW);
    expect(chooseHomeGraph(db, bea.id, 'consistency', NOW)).toBe(true);
    expect(saveStep(db, bea.id, 'dose', 500, NOW)).toBe(true);
    skipBasketStep(db, bea.id, NOW);
    addTag(db, bea.id, { name: 'Bergamot', family: 'fruity' }, NOW);
    expect(
      db.select().from(appState).where(eq(appState.userId, demo.userId)).get()?.homeGraph
    ).not.toBe('consistency');
  });

  it('a waiting shot from the phone with the other account’s ids is refused or kept for its own account', () => {
    const queued = (kind: 'new' | 'edit', input: ShotInput, ownerId = bea.id) => {
      const { brewedAt, ...request } = input;
      return receiveQueued(
        db,
        bea.id,
        {
          ownerId,
          kind,
          shot: { ...request, newTagNames: [] },
          ...(kind === 'new' ? { brewedAt } : {})
        },
        NOW
      ).outcome;
    };
    // A read the server cannot do would also be "refused": the right shape goes through as Bea's own.
    expect(queued('new', shotInput(bea))).toBe('saved');
    expect(queued('new', shotInput(bea, { id: theirs.shotId }))).toBe('refused');
    expect(queued('edit', shotInput(bea, { id: theirs.shotId }))).toBe('gone');
    expect(queued('new', shotInput(bea, { beanId: demo.beanId }))).toBe('refused');
    expect(queued('new', shotInput(bea), demo.userId)).toBe('other-account');
    expect(
      receiveQueued(
        db,
        bea.id,
        { ownerId: bea.id, kind: 'rate', shotId: theirs.shotId, score: 2 },
        NOW
      ).outcome
    ).toBe('gone');
  });

  it('importing the other account’s export is refused, into a journal with entries and into an empty one', async () => {
    const file = readImport(JSON.stringify(exportEverything(db, demo.userId, NOW)));
    if (!file.ok) throw new Error(file.problem);
    expect(() => mergeEverything(db, bea.id, file.data)).toThrow(OTHER_ACCOUNT);
    const carl = await addAccount(db, { name: 'Carl', timeZone: 'UTC' }, NOW);
    expect(isJournalEmpty(db, carl.id)).toBe(true);
    expect(() => importEverything(db, carl.id, file.data, NOW)).toThrow(OTHER_ACCOUNT);
    // Nothing of the file went in, and Carl still has his built-in flavor notes.
    expect(isJournalEmpty(db, carl.id)).toBe(true);
    expect(db.select().from(tag).where(eq(tag.ownerId, carl.id)).all().length).toBeGreaterThan(0);
  });

  it('after all of it, the other account’s journal is exactly as it was', () => {
    const after = othersRows();
    // Carl was added meanwhile; everything else is as it was.
    for (const [table, rows] of Object.entries(after))
      after[table] = rows.filter((row) => !JSON.stringify(row).includes(carlId()));
    expect(after).toEqual(before);
  });
});

function carlId(): string {
  return (db.$client.prepare("select id from user where name = 'Carl'").get() as { id: string }).id;
}
