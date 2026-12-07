// Import: an "Export everything" file, read and checked in src/lib/domain/import.ts. Into an account
// that holds nothing yet it moves the whole journal (importEverything); into one that already has
// entries it adds what is not there yet (mergeEverything). Rows keep their own ids, in one transaction,
// so a file that fails halfway leaves the account as it was.
import { and, eq, sql } from 'drizzle-orm';
import type { ImportData } from '../../domain/import';
import { validTimeZone } from '../auth/account';
import type { Queryable } from './client';
import {
  appState,
  bean,
  gear,
  methodSetup,
  prepStep,
  recipe,
  routine,
  shot,
  shotTag,
  tag,
  tagMerged,
  tagPairKept,
  userSettings
} from './schema';

/** The import refused; the message can be shown as it is. */
export class ImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ImportError';
  }
}

export const NOT_EMPTY =
  'This journal already has gear, beans or brew prep. Import only goes into a new, empty journal.';

/**
 * True while the account has no gear, beans, brew prep steps, routines or shots: what a new account
 * has. Its flavor notes don't count; the file's replace them.
 */
export function isJournalEmpty(db: Queryable, ownerId: string): boolean {
  return [gear, bean, prepStep, routine, recipe, shot].every(
    (table) => !db.select({ id: table.id }).from(table).where(eq(table.ownerId, ownerId)).get()
  );
}

const CHUNK = 200;
function insertAll<T>(rows: readonly T[], insert: (chunk: T[]) => void) {
  for (let i = 0; i < rows.length; i += CHUNK) insert(rows.slice(i, i + CHUNK));
}

/** What an import brought in, for the line under the button. */
export type ImportCounts = { shots: number; beans: number; gear: number };

/** Puts the file's rows into the account. Throws ImportError when the journal is not empty. */
export function importEverything(
  db: Queryable,
  ownerId: string,
  data: ImportData,
  now: number
): ImportCounts {
  return db.transaction((tx) => {
    if (!isJournalEmpty(tx, ownerId)) throw new ImportError(NOT_EMPTY);
    const owned = <T extends object>(row: T) => ({ ...row, ownerId });

    // A new account's flavor notes are only the built-in ones, unused: the file's take their place.
    tx.delete(tagPairKept).where(eq(tagPairKept.ownerId, ownerId)).run();
    tx.delete(tagMerged).where(eq(tagMerged.ownerId, ownerId)).run();
    tx.delete(tag).where(eq(tag.ownerId, ownerId)).run();
    // The journal is empty now: an id of the file that is already here belongs to another account.
    refuseOtherAccounts(tx, ownerId, data);

    insertAll(data.gear, (rows) => tx.insert(gear).values(rows.map(owned)).run());
    insertAll(data.prepSteps, (rows) => tx.insert(prepStep).values(rows.map(owned)).run());
    insertAll(data.routines, (rows) => tx.insert(routine).values(rows.map(owned)).run());
    // A re-buy points to another bag in the file: linked once every bag is in.
    insertAll(data.beans, (rows) =>
      tx
        .insert(bean)
        .values(rows.map((b) => owned({ ...b, rebuyOfId: null })))
        .run()
    );
    for (const b of data.beans)
      if (b.rebuyOfId)
        tx.update(bean).set({ rebuyOfId: b.rebuyOfId }).where(eq(bean.id, b.id)).run();
    insertAll(data.tags, (rows) => tx.insert(tag).values(rows.map(owned)).run());
    insertAll(data.recipes, (rows) => tx.insert(recipe).values(rows.map(owned)).run());
    insertAll(data.shots, (rows) => tx.insert(shot).values(rows.map(owned)).run());
    insertAll(data.shotTags, (rows) => tx.insert(shotTag).values(rows).run());

    insertAll(data.methodSetups, (rows) =>
      tx
        .insert(methodSetup)
        .values(rows.map((m) => ({ ...m, userId: ownerId, createdAt: now, updatedAt: now })))
        .run()
    );
    if (data.mySetup)
      tx.update(userSettings)
        .set({
          ...data.mySetup,
          timeZone: validTimeZone(data.mySetup.timeZone),
          updatedAt: now
        })
        .where(eq(userSettings.userId, ownerId))
        .run();
    tx.update(appState)
      .set({ brewNextRecipeId: data.brewNextRecipeId, updatedAt: now })
      .where(eq(appState.userId, ownerId))
      .run();
    return { shots: data.shots.length, beans: data.beans.length, gear: data.gear.length };
  });
}

/** Throws OTHER_ACCOUNT when a row of the file has an id another account on this server uses. */
function refuseOtherAccounts(tx: Queryable, ownerId: string, data: ImportData): void {
  const rowsOf = [
    [gear, data.gear],
    [prepStep, data.prepSteps],
    [routine, data.routines],
    [bean, data.beans],
    [tag, data.tags],
    [recipe, data.recipes],
    [shot, data.shots]
  ] as const;
  for (const [table, rows] of rowsOf)
    for (const { id } of rows as readonly { id: string }[]) {
      const found = tx.select({ ownerId: table.ownerId }).from(table).where(eq(table.id, id)).get();
      if (found && found.ownerId !== ownerId) throw new ImportError(OTHER_ACCOUNT);
    }
}

export const OTHER_ACCOUNT =
  'This file holds entries of another account on this server. Nothing was imported.';

/**
 * Adds the file's journal to an account that already has entries (docs/SPEC.md §4.8): a row whose id is
 * already here (the same file imported again) is left as it is here; a flavor note named like one here
 * (ignoring case) is that note; a recipe identical to one here is that recipe. My setup, the time zone,
 * the steps and Brew next stay as they are here. An id another account uses refuses the whole file.
 */
export function mergeEverything(db: Queryable, ownerId: string, data: ImportData): ImportCounts {
  return db.transaction((tx) => {
    const owned = <T extends object>(row: T) => ({ ...row, ownerId });
    type Owned = typeof gear | typeof bean | typeof prepStep | typeof routine | typeof recipe;
    /** The rows not here yet. */
    const fresh = <T extends { id: string }>(table: Owned | typeof shot | typeof tag, rows: T[]) =>
      rows.filter((row) => {
        const found = tx
          .select({ ownerId: table.ownerId })
          .from(table)
          .where(eq(table.id, row.id))
          .get();
        if (found && found.ownerId !== ownerId) throw new ImportError(OTHER_ACCOUNT);
        return !found;
      });

    const newGear = fresh(gear, data.gear);
    insertAll(newGear, (rows) => tx.insert(gear).values(rows.map(owned)).run());
    insertAll(fresh(prepStep, data.prepSteps), (rows) =>
      tx.insert(prepStep).values(rows.map(owned)).run()
    );
    insertAll(fresh(routine, data.routines), (rows) =>
      tx.insert(routine).values(rows.map(owned)).run()
    );
    const newBeans = fresh(bean, data.beans);
    insertAll(newBeans, (rows) =>
      tx
        .insert(bean)
        .values(rows.map((b) => owned({ ...b, rebuyOfId: null })))
        .run()
    );
    for (const b of newBeans)
      if (b.rebuyOfId)
        tx.update(bean).set({ rebuyOfId: b.rebuyOfId }).where(eq(bean.id, b.id)).run();

    // Flavor notes: the same id, or the same name here, is the note here.
    const tagIds = new Map<string, string>();
    for (const t of fresh(tag, data.tags)) {
      const named = tx
        .select({ id: tag.id })
        .from(tag)
        .where(and(eq(tag.ownerId, ownerId), sql`lower(${tag.name}) = lower(${t.name})`))
        .get();
      if (named) tagIds.set(t.id, named.id);
      else tx.insert(tag).values(owned(t)).run();
    }

    // Recipes: one identical to a recipe here (bean, machine, fingerprint and dose) is that recipe.
    const recipeIds = new Map<string, string>();
    for (const r of fresh(recipe, data.recipes)) {
      const same = tx
        .select({ id: recipe.id })
        .from(recipe)
        .where(
          and(
            eq(recipe.ownerId, ownerId),
            eq(recipe.beanId, r.beanId),
            eq(recipe.machineId, r.machineId),
            eq(recipe.fingerprint, r.fingerprint),
            eq(recipe.dose, r.dose)
          )
        )
        .get();
      if (same) recipeIds.set(r.id, same.id);
      else tx.insert(recipe).values(owned(r)).run();
    }

    const newShots = fresh(shot, data.shots);
    insertAll(newShots, (rows) =>
      tx
        .insert(shot)
        .values(rows.map((s) => owned({ ...s, recipeId: recipeIds.get(s.recipeId) ?? s.recipeId })))
        .run()
    );
    const added = new Set(newShots.map((s) => s.id));
    const links = new Map<string, { shotId: string; tagId: string }>();
    for (const link of data.shotTags)
      if (added.has(link.shotId)) {
        const tagId = tagIds.get(link.tagId) ?? link.tagId;
        links.set(`${link.shotId} ${tagId}`, { shotId: link.shotId, tagId });
      }
    insertAll([...links.values()], (rows) => tx.insert(shotTag).values(rows).run());

    return { shots: newShots.length, beans: newBeans.length, gear: newGear.length };
  });
}
