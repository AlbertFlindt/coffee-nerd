// Library › Brew prep: your routines, each for one or more brew methods, and the steps they are built
// from. Every query is scoped to the signed-in account. A step a shot used keeps what its recorded values mean; a step in a routine
// stays.
import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import {
  prepStepSettingSchema,
  routineStepsSchema,
  validateRoutineAgainstSteps,
  type PrepStepSetting,
  type RoutineProblem,
  type RoutineSteps
} from '../../domain/schemas';
import { trimmed } from '../../domain/gear';
import { standardDeviation } from '../../domain/statistics';
import { BREW_METHODS, type BrewMethod } from '../../domain/method';
import type { Db, Queryable } from './client';
import { newId } from './ids';
import { appState, methodSetup, prepStep, recipe, routine, shot, userSettings } from './schema';
import { setupUses } from './setup-uses';

export type RoutineCard = {
  id: string;
  name: string;
  /** Step names in order: the mini flow on the card. */
  steps: string[];
  /** Each step's value as the routine sets it ("20 s", "15 kg", an option); null without a setting. */
  stepValues: (string | null)[];
  /** The brew methods it is offered for, in the order of BREW_METHODS. */
  methods: BrewMethod[];
  /** A My setup's routine or the last shot's. */
  inUse: boolean;
  /** Every method it is for has it in its My setup: it is not asked about for new shots. */
  inMySetup: boolean;
  /** The methods it is for that have a My setup: "Use it for new shots" makes it their routine. */
  setupMethods: BrewMethod[];
  shots: number;
  /** Average over the rated shots; null when none is rated. */
  averageScore: number | null;
  /** The sample standard deviation of the rated scores; null with fewer than two. */
  spread: number | null;
};

export type StepItem = {
  id: string;
  name: string;
  /** What the chip shows after the name ("seconds", "kg"); null for no setting or a list. */
  unit: string | null;
  setting: PrepStepSetting;
  /** A shot has used it. */
  used: boolean;
  /** Names of the routines (not archived) that contain it. */
  routines: string[];
};

export type BrewPrepPage = { routines: RoutineCard[]; steps: StepItem[] };

export type StepInput = { name: string; setting: PrepStepSetting };

/** What was wrong, as schema paths ("name", "setting: used"); the page turns them into words. */
export class StepRejected extends Error {
  constructor(readonly problems: string[]) {
    super(`Step rejected: ${problems.join('; ')}`);
    this.name = 'StepRejected';
  }
}

export function unitOf(setting: PrepStepSetting): string | null {
  if (setting.kind === 'number') return setting.unit;
  if (setting.kind === 'seconds') return 'seconds';
  return null;
}

/** Step ids any of your recipes recorded: steps a shot has used. */
function usedStepIds(db: Queryable, ownerId: string): Set<string> {
  const ids = new Set<string>();
  for (const { setup } of db
    .select({ setup: recipe.setup })
    .from(recipe)
    .where(eq(recipe.ownerId, ownerId))
    .all())
    for (const step of setup.routine?.steps ?? []) ids.add(step.stepId);
  return ids;
}

/** The Brew prep page: routines and steps in the order they were made. */
export function loadBrewPrep(db: Queryable, ownerId: string): BrewPrepPage {
  const steps = db
    .select()
    .from(prepStep)
    .where(and(eq(prepStep.ownerId, ownerId), isNull(prepStep.archivedAt)))
    .orderBy(prepStep.createdAt, sql`rowid`)
    .all();
  const routines = db
    .select()
    .from(routine)
    .where(and(eq(routine.ownerId, ownerId), isNull(routine.archivedAt)))
    .orderBy(routine.createdAt, sql`rowid`)
    .all();
  const known = db
    .select({ id: prepStep.id, name: prepStep.name, setting: prepStep.setting })
    .from(prepStep)
    .where(eq(prepStep.ownerId, ownerId))
    .all();
  const allSteps = new Map(known.map((s) => [s.id, s.name]));
  const settingOf = new Map(known.map((s) => [s.id, s.setting as PrepStepSetting]));
  const valueText = (stepId: string, value: RoutineSteps[number]['value']): string | null => {
    const setting = settingOf.get(stepId);
    if (!setting || value === null) return null;
    if (setting.kind === 'choice')
      return setting.options.find((o) => o.id === value)?.label ?? null;
    if (typeof value !== 'number') return null;
    return trimmed(value, setting.kind === 'number' ? setting.unit : 's');
  };

  const uses = setupUses(db, ownerId);
  const last = db
    .select({ routineId: recipe.routineId })
    .from(shot)
    .innerJoin(recipe, eq(recipe.id, shot.recipeId))
    .where(eq(shot.ownerId, ownerId))
    .orderBy(desc(shot.brewedAt), desc(shot.id))
    .get();
  const inUse = new Set([...uses.routines.keys(), last?.routineId].filter(Boolean));

  const scores = db
    .select({ routineId: recipe.routineId, score: shot.score })
    .from(shot)
    .innerJoin(recipe, eq(recipe.id, shot.recipeId))
    .where(eq(shot.ownerId, ownerId))
    .all();

  const used = usedStepIds(db, ownerId);
  return {
    routines: routines.map((r) => {
      const ofRoutine = scores.filter((s) => s.routineId === r.id);
      const rated = ofRoutine.filter((s) => s.score !== null).map((s) => s.score!);
      return {
        id: r.id,
        name: r.name,
        steps: r.steps.map((s) => allSteps.get(s.stepId) ?? ''),
        stepValues: r.steps.map((s) => valueText(s.stepId, s.value)),
        methods: ordered(r.methods),
        inUse: inUse.has(r.id),
        inMySetup: ordered(r.methods).every((m) => uses.routines.get(r.id)?.includes(m)),
        setupMethods: ordered(r.methods).filter((m) => uses.setUp.has(m)),
        shots: ofRoutine.length,
        averageScore: rated.length ? rated.reduce((a, b) => a + b, 0) / rated.length : null,
        spread: standardDeviation(rated)
      };
    }),
    steps: steps.map((s) => ({
      id: s.id,
      name: s.name,
      unit: unitOf(s.setting),
      setting: s.setting,
      used: used.has(s.id),
      routines: routines.filter((r) => r.steps.some((x) => x.stepId === s.id)).map((r) => r.name)
    }))
  };
}

function checked(input: StepInput): StepInput {
  const problems: string[] = [];
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) problems.push('name: required');
  const setting = prepStepSettingSchema.safeParse(input.setting);
  if (!setting.success)
    problems.push(...setting.error.issues.map((i) => `setting.${i.path.join('.')}: ${i.message}`));
  if (problems.length > 0) throw new StepRejected(problems);
  return { name, setting: setting.data! };
}

/** New step. */
export function addStep(db: Db, ownerId: string, input: StepInput, now: number): string {
  const step = checked(input);
  const id = newId(now);
  db.insert(prepStep)
    .values({ id, ownerId, ...step, createdAt: now, updatedAt: now })
    .run();
  return id;
}

/** Once used, the kind of setting, its unit and its list options stay. */
function keepsMeaning(before: PrepStepSetting, after: PrepStepSetting): boolean {
  if (before.kind !== after.kind) return false;
  if (before.kind === 'number' && after.kind === 'number') return before.unit === after.unit;
  if (before.kind === 'choice' && after.kind === 'choice') {
    const ids = new Set(after.options.map((o) => o.id));
    return before.options.every((o) => ids.has(o.id));
  }
  return true;
}

/** A routine value in words, with the step's unit: "15 kg", "20 s", or the option's label. */
function valueText(setting: PrepStepSetting, value: number | string | undefined): string {
  if (typeof value === 'string')
    return setting.kind === 'choice'
      ? (setting.options.find((o) => o.id === value)?.label ?? value)
      : value;
  if (value === undefined) return '';
  const unit = setting.kind === 'number' ? setting.unit : setting.kind === 'seconds' ? 's' : '';
  return trimmed(value, unit || undefined);
}

/**
 * The routines (not archived) that hold this step and would no longer fit its new setting, each
 * as a "routine: …" problem in words.
 */
function routineClashes(
  db: Queryable,
  ownerId: string,
  id: string,
  before: PrepStepSetting,
  after: PrepStepSetting
): string[] {
  const holders = db
    .select({ name: routine.name, steps: routine.steps })
    .from(routine)
    .where(and(eq(routine.ownerId, ownerId), isNull(routine.archivedAt)))
    .all()
    .filter((r) => r.steps.some((s) => s.stepId === id));
  const words = (name: string, p: RoutineProblem) =>
    p.problem === 'out_of_range'
      ? `routine: ${name} uses ${valueText(after, p.value)}, outside this range`
      : p.problem === 'not_an_option'
        ? `routine: ${name} uses ${valueText(before, p.value)}, which this list no longer has`
        : `routine: ${name} uses this step with its current setting; change the routine first`;
  const problems: string[] = [];
  for (const r of holders) {
    const own = r.steps.filter((s) => s.stepId === id);
    const found = validateRoutineAgainstSteps(own, { [id]: after });
    if (found.length > 0) problems.push(words(r.name, found[0]));
  }
  return problems;
}

/** Saves a step's sheet. */
export function saveStep(db: Db, ownerId: string, id: string, input: StepInput, now: number): void {
  const existing = db
    .select()
    .from(prepStep)
    .where(and(eq(prepStep.id, id), eq(prepStep.ownerId, ownerId), isNull(prepStep.archivedAt)))
    .get();
  if (!existing) throw new StepRejected(['step: not found']);
  const step = checked(input);
  if (usedStepIds(db, ownerId).has(id) && !keepsMeaning(existing.setting, step.setting))
    throw new StepRejected(['setting: used']);
  const broken = routineClashes(db, ownerId, id, existing.setting, step.setting);
  if (broken.length > 0) throw new StepRejected(broken);
  db.update(prepStep)
    .set({ ...step, updatedAt: now })
    .where(and(eq(prepStep.id, id), eq(prepStep.ownerId, ownerId)))
    .run();
}

/**
 * Removes a step: refused while a routine (not archived) contains it; archived when a
 * shot used it; otherwise deleted, also from archived routines. Null when it is not yours.
 */
export function removeStep(
  db: Db,
  ownerId: string,
  id: string,
  now: number
): 'deleted' | 'archived' | 'in_routine' | null {
  const existing = db
    .select({ id: prepStep.id })
    .from(prepStep)
    .where(and(eq(prepStep.id, id), eq(prepStep.ownerId, ownerId), isNull(prepStep.archivedAt)))
    .get();
  if (!existing) return null;
  const holders = db
    .select({ id: routine.id, steps: routine.steps, archivedAt: routine.archivedAt })
    .from(routine)
    .where(eq(routine.ownerId, ownerId))
    .all()
    .filter((r) => r.steps.some((s) => s.stepId === id));
  if (holders.some((r) => r.archivedAt === null)) return 'in_routine';
  const where = and(eq(prepStep.id, id), eq(prepStep.ownerId, ownerId));
  if (usedStepIds(db, ownerId).has(id)) {
    db.update(prepStep).set({ archivedAt: now, updatedAt: now }).where(where).run();
    return 'archived';
  }
  // Unused, so it goes, also from the archived routines that still hold it.
  db.transaction((tx) => {
    for (const r of holders)
      tx.update(routine)
        .set({ steps: r.steps.filter((s) => s.stepId !== id), updatedAt: now })
        .where(and(eq(routine.id, r.id), eq(routine.ownerId, ownerId)))
        .run();
    tx.delete(prepStep).where(where).run();
  });
  return 'deleted';
}

// --- routines ---

export type RoutineInput = {
  name: string;
  steps: RoutineSteps;
  /** The brew methods it is for; espresso when left out (a routine from before brew prep). */
  methods?: BrewMethod[];
};

/** Methods in a fixed order, without repeats or unknown ones. */
export function ordered(methods: readonly string[]): BrewMethod[] {
  return BREW_METHODS.filter((m) => methods.includes(m));
}

export type RoutineItem = {
  id: string;
  name: string;
  steps: RoutineSteps;
  methods: BrewMethod[];
  /** A My setup uses it: it is neither archived nor deleted. */
  inMySetup: boolean;
  /** The methods whose My setup uses it: it stays for them. */
  setupMethods: BrewMethod[];
  /** A shot used it: it is archived, not deleted. */
  used: boolean;
};

/** What was wrong, as paths ("name: required", "steps: none"); the page turns them into words. */
export class RoutineRejected extends Error {
  constructor(readonly problems: string[]) {
    super(`Routine rejected: ${problems.join('; ')}`);
    this.name = 'RoutineRejected';
  }
}

function routineUsed(db: Queryable, ownerId: string, id: string): boolean {
  return !!db
    .select({ id: recipe.id })
    .from(recipe)
    .where(and(eq(recipe.ownerId, ownerId), eq(recipe.routineId, id)))
    .get();
}

/** A routine for the builder, or null when it is not yours or archived. */
export function loadRoutine(db: Queryable, ownerId: string, id: string): RoutineItem | null {
  const row = db
    .select()
    .from(routine)
    .where(and(eq(routine.id, id), eq(routine.ownerId, ownerId), isNull(routine.archivedAt)))
    .get();
  if (!row) return null;
  const setupMethods = setupUses(db, ownerId).routines.get(row.id) ?? [];
  return {
    id: row.id,
    name: row.name,
    steps: row.steps,
    methods: ordered(row.methods),
    inMySetup: setupMethods.length > 0,
    setupMethods: ordered(setupMethods),
    used: routineUsed(db, ownerId, row.id)
  };
}

/** The routine as typed, checked: a name, a brew method, at least one of your steps, values that fit. */
function checkedRoutine(
  db: Queryable,
  ownerId: string,
  input: RoutineInput
): Required<RoutineInput> {
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  const parsed = routineStepsSchema.safeParse(input.steps);
  const methods = Array.isArray(input.methods) ? ordered(input.methods) : ['espresso' as const];
  const problems: string[] = [];
  if (!name) problems.push('name: required');
  if (methods.length === 0) problems.push('methods: none');
  if (!parsed.success) throw new RoutineRejected([...problems, 'steps: invalid']);
  const steps = parsed.data;
  if (steps.length === 0) problems.push('steps: none');
  if (problems.length > 0) throw new RoutineRejected(problems);
  const ids = [...new Set(steps.map((s) => s.stepId))];
  const settings = Object.fromEntries(
    db
      .select({ id: prepStep.id, setting: prepStep.setting })
      .from(prepStep)
      .where(
        and(inArray(prepStep.id, ids), eq(prepStep.ownerId, ownerId), isNull(prepStep.archivedAt))
      )
      .all()
      .map((s) => [s.id, s.setting])
  );
  if (Object.keys(settings).length !== ids.length) throw new RoutineRejected(['steps: not found']);
  const found = validateRoutineAgainstSteps(steps, settings);
  if (found.length > 0)
    throw new RoutineRejected(found.map((p) => `steps.${p.index}: ${p.problem}`));
  return { name, steps, methods };
}

/** New routine. */
export function addRoutine(db: Db, ownerId: string, input: RoutineInput, now: number): string {
  const r = checkedRoutine(db, ownerId, input);
  const id = newId(now);
  db.insert(routine)
    .values({ id, ownerId, ...r, createdAt: now, updatedAt: now })
    .run();
  return id;
}

/** Saves the builder. Shots keep the routine as it was in their recipe. */
export function saveRoutine(
  db: Db,
  ownerId: string,
  id: string,
  input: RoutineInput,
  now: number
): void {
  const item = loadRoutine(db, ownerId, id);
  if (!item) throw new RoutineRejected(['routine: not found']);
  const r = checkedRoutine(db, ownerId, input);
  // A method whose My setup uses the routine keeps it.
  if (item.setupMethods.some((m) => !r.methods.includes(m)))
    throw new RoutineRejected(['methods: in_my_setup']);
  db.update(routine)
    .set({ ...r, updatedAt: now })
    .where(and(eq(routine.id, id), eq(routine.ownerId, ownerId)))
    .run();
}

/** Archives a routine: not a My setup's. Null when it is not yours. */
export function archiveRoutine(
  db: Db,
  ownerId: string,
  id: string,
  now: number
): 'archived' | 'in_my_setup' | null {
  const item = loadRoutine(db, ownerId, id);
  if (!item) return null;
  if (item.inMySetup) return 'in_my_setup';
  db.update(routine)
    .set({ archivedAt: now, updatedAt: now })
    .where(and(eq(routine.id, id), eq(routine.ownerId, ownerId)))
    .run();
  return 'archived';
}

/**
 * "Use it for new shots?" answered yes: the routine becomes the My setup routine of each method it is
 * for that has a My setup, and the next shot of every method it is for starts with it. False when it
 * is not yours or is archived.
 */
export function useForNewShots(db: Db, ownerId: string, id: string, now: number): boolean {
  const found = db
    .select({ id: routine.id, methods: routine.methods })
    .from(routine)
    .where(and(eq(routine.id, id), eq(routine.ownerId, ownerId), isNull(routine.archivedAt)))
    .get();
  if (!found) return false;
  const setUp = setupUses(db, ownerId).setUp;
  db.transaction((tx) => {
    if (found.methods.includes('espresso') && setUp.has('espresso'))
      tx.update(userSettings)
        .set({ defaultRoutineId: id, updatedAt: now })
        .where(eq(userSettings.userId, ownerId))
        .run();
    const others = found.methods.filter((m) => m !== 'espresso');
    if (others.length > 0)
      tx.update(methodSetup)
        .set({ routineId: id, updatedAt: now })
        .where(and(eq(methodSetup.userId, ownerId), inArray(methodSetup.method, others)))
        .run();
    tx.update(appState)
      .set({ nextRoutineId: id, updatedAt: now })
      .where(eq(appState.userId, ownerId))
      .run();
  });
  return true;
}

/** Deletes a routine no shot used; not My setup's. Null when it is not yours. */
export function deleteRoutine(
  db: Db,
  ownerId: string,
  id: string
): 'deleted' | 'used' | 'in_my_setup' | null {
  const item = loadRoutine(db, ownerId, id);
  if (!item) return null;
  if (item.inMySetup) return 'in_my_setup';
  if (item.used) return 'used';
  db.delete(routine)
    .where(and(eq(routine.id, id), eq(routine.ownerId, ownerId)))
    .run();
  return 'deleted';
}
