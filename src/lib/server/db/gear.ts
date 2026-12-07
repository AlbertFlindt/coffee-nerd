// Gear: the Gear page, the gear pages, archiving, and the Library summaries.
// Every query is scoped to the signed-in account.
import { and, asc, count, desc, eq, isNull } from 'drizzle-orm';
import { roastAgeDays } from '../../domain/bean';
import {
  basketName,
  basketSummary,
  brewerSummary,
  dripperSummary,
  filterSummary,
  grinderSummary,
  machineSummary,
  withoutRetiredPhases
} from '../../domain/gear';
import {
  gearSchema,
  type BasketSpec,
  type BrewerSpec,
  type DripperSpec,
  type FilterSpec,
  type GrinderSpec,
  type MachineSpec
} from '../../domain/schemas';
import { setupDetail } from '../../domain/shot-form';
import { decimalsFor, formatQuantity } from '../../domain/units';
import type { Db, Queryable } from './client';
import { newId } from './ids';
import { bean, gear, prepStep, recipe, routine, shotTag, tag, userSettings } from './schema';

type Kind = 'machine' | 'grinder' | 'basket' | 'brewer' | 'dripper' | 'filter';

/** What a gear page saves: a basket is named by its brand and size, so it has no name. */
export type GearInput =
  | { kind: 'machine'; name: string; spec: MachineSpec }
  | { kind: 'grinder'; name: string; spec: GrinderSpec }
  | { kind: 'basket'; spec: BasketSpec }
  | { kind: 'brewer'; name: string; spec: BrewerSpec }
  | { kind: 'dripper'; name: string; spec: DripperSpec }
  | { kind: 'filter'; name: string; spec: FilterSpec };

export type GearItem = {
  id: string;
  kind: Kind;
  name: string;
  spec: MachineSpec | GrinderSpec | BasketSpec | BrewerSpec | DripperSpec | FilterSpec;
  /** My setup uses it: the Default chip, and no Archive. */
  isDefault: boolean;
  archived: boolean;
};

export type GearRow = { id: string; name: string; summary: string; isDefault: boolean };

export type GearPage = {
  /** The My setup card; null until My setup has a machine and a grinder. */
  mySetup: {
    machine: string;
    grinder: string;
    basket: string | null;
    routine: string | null;
    /** "Dose 18.0 g · Yield 36.0 g · Grind 1.6" */
    values: string;
    /** "93 °C · Flat 9.0 bar · Preinfusion 4 s" */
    setup: string;
  } | null;
  machines: GearRow[];
  grinders: GearRow[];
  baskets: GearRow[];
  /** Cold brew brewers. */
  brewers: GearRow[];
  /** Pour over drippers and filters. */
  drippers: GearRow[];
  filters: GearRow[];
};

export class GearRejected extends Error {
  constructor(readonly problems: string[]) {
    super(`Gear rejected: ${problems.join('; ')}`);
    this.name = 'GearRejected';
  }
}

function settingsOf(db: Queryable, ownerId: string) {
  return db.select().from(userSettings).where(eq(userSettings.userId, ownerId)).get();
}

function defaultsOf(settings: ReturnType<typeof settingsOf>): Set<string> {
  return new Set(
    [settings?.defaultMachineId, settings?.defaultGrinderId, settings?.defaultBasketId].filter(
      (id): id is string => !!id
    )
  );
}

export function summaryOf(kind: Kind, spec: unknown): string {
  if (kind === 'machine') return machineSummary(spec as MachineSpec);
  if (kind === 'grinder') return grinderSummary(spec as GrinderSpec);
  if (kind === 'brewer') return brewerSummary(spec as BrewerSpec);
  if (kind === 'dripper') return dripperSummary(spec as DripperSpec);
  if (kind === 'filter') return filterSummary(spec as FilterSpec);
  return basketSummary(spec as BasketSpec);
}

/** The Gear page: My setup, then machines, grinders, baskets and brewers; archived gear is left out. */
export function loadGearPage(db: Queryable, ownerId: string): GearPage {
  const settings = settingsOf(db, ownerId);
  const defaults = defaultsOf(settings);
  const rows = db
    .select()
    .from(gear)
    .where(and(eq(gear.ownerId, ownerId), isNull(gear.archivedAt)))
    .orderBy(asc(gear.createdAt), asc(gear.id))
    .all();
  const of = (kind: Kind): GearRow[] =>
    rows
      .filter((r) => r.kind === kind)
      .map((r) => ({
        id: r.id,
        name: r.name,
        summary: summaryOf(kind, r.spec),
        isDefault: defaults.has(r.id)
      }));
  return {
    mySetup: mySetupCard(db, ownerId, settings),
    machines: of('machine'),
    grinders: of('grinder'),
    baskets: of('basket'),
    brewers: of('brewer'),
    drippers: of('dripper'),
    filters: of('filter')
  };
}

function mySetupCard(
  db: Queryable,
  ownerId: string,
  settings: ReturnType<typeof settingsOf>
): GearPage['mySetup'] {
  if (!settings?.defaultMachineId || !settings.defaultGrinderId) return null;
  const byId = (id: string | null) =>
    id
      ? db
          .select()
          .from(gear)
          .where(and(eq(gear.id, id), eq(gear.ownerId, ownerId)))
          .get()
      : undefined;
  const machine = byId(settings.defaultMachineId);
  const grinder = byId(settings.defaultGrinderId);
  if (!machine || !grinder) return null;
  const basket = byId(settings.defaultBasketId);
  const r = settings.defaultRoutineId
    ? db
        .select({ name: routine.name })
        .from(routine)
        .where(and(eq(routine.id, settings.defaultRoutineId), eq(routine.ownerId, ownerId)))
        .get()
    : undefined;
  const grams = (value: number, step: number) =>
    formatQuantity(value, { decimals: Math.max(1, decimalsFor(value, step)), unit: 'g' });
  const step = (grinder.spec as GrinderSpec).dial.step;
  const values = [
    settings.defaultDose !== null ? `Dose ${grams(settings.defaultDose, settings.doseStep)}` : null,
    settings.defaultYield !== null
      ? `Yield ${grams(settings.defaultYield, settings.yieldStep)}`
      : null,
    settings.defaultGrind !== null
      ? `Grind ${formatQuantity(settings.defaultGrind, { decimals: decimalsFor(settings.defaultGrind, step) })}`
      : null
  ].filter((v) => v !== null);
  return {
    machine: machine.name,
    grinder: grinder.name,
    basket: basket?.name ?? null,
    routine: r?.name ?? null,
    values: values.join(' · '),
    setup: setupDetail(
      { features: settings.defaultFeatures as never, routine: null },
      (machine.spec as MachineSpec).features
    )
  };
}

/** One gear item for its page; null when it is not yours. */
export function loadGear(db: Queryable, ownerId: string, id: string): GearItem | null {
  const row = db
    .select()
    .from(gear)
    .where(and(eq(gear.id, id), eq(gear.ownerId, ownerId)))
    .get();
  if (!row) return null;
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    spec: row.spec as GearItem['spec'],
    isDefault: defaultsOf(settingsOf(db, ownerId)).has(row.id),
    archived: row.archivedAt !== null
  };
}

/** The input checked against its kind's schema; a basket's name comes from it. */
function checked(input: GearInput): { kind: Kind; name: string; spec: GearItem['spec'] } {
  // A basket's name is built after the check, from its trimmed brand and size; until then it only has to
  // pass the name rule, which a missing brand reports instead.
  const name = input.kind === 'basket' ? 'basket' : input.name;
  const parsed = gearSchema.safeParse({ kind: input.kind, name, spec: input.spec });
  if (!parsed.success)
    throw new GearRejected(parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`));
  return parsed.data.kind === 'basket'
    ? { ...parsed.data, name: basketName(parsed.data.spec) }
    : parsed.data;
}

/** Adds a machine, grinder, basket, brewer, dripper or filter. */
export function addGear(db: Db, ownerId: string, input: GearInput, now: number): string {
  const item = checked(input);
  const id = newId(now);
  db.insert(gear)
    .values({
      id,
      ownerId,
      kind: item.kind,
      name: item.name,
      spec: item.spec,
      createdAt: now,
      updatedAt: now
    })
    .run();
  return id;
}

/** Feature keys any of your recipes has in its setup, i.e. features a shot used. */
export function usedFeatureKeys(db: Queryable, ownerId: string): string[] {
  const keys = new Set<string>();
  for (const { setup } of db
    .select({ setup: recipe.setup })
    .from(recipe)
    .where(eq(recipe.ownerId, ownerId))
    .all())
    for (const key of Object.keys(setup.features)) keys.add(key);
  return [...keys];
}

/**
 * A custom feature a shot used stays, with its kind of value, its unit and its list
 * options, so the values recipes hold keep their meaning. It can still be renamed, switched off, given
 * new options, and a new step or range.
 */
function assertUsedFeaturesKept(db: Queryable, ownerId: string, id: string, spec: MachineSpec) {
  const existing = loadGear(db, ownerId, id);
  if (existing?.kind !== 'machine') return;
  const now = new Map(spec.features.map((f) => [f.key, f.value]));
  const changed = (existing.spec as MachineSpec).features.filter((f) => {
    if (f.builtIn) return false;
    const next = now.get(f.key);
    if (!next || next.kind !== f.value.kind) return true;
    // The unit is what the stored numbers mean.
    if (f.value.kind === 'number' && next.kind === 'number' && next.unit !== f.value.unit)
      return true;
    if (f.value.kind !== 'choice' || next.kind !== 'choice') return false;
    const ids = new Set(next.options.map((o) => o.id));
    return f.value.options.some((o) => !ids.has(o.id));
  });
  if (changed.length === 0) return;
  const used = new Set(usedFeatureKeys(db, ownerId));
  if (changed.some((f) => used.has(f.key))) throw new GearRejected(['spec.features: used']);
}

/** Saves a gear page. The kind never changes; archived gear is not saved. */
export function saveGear(db: Db, ownerId: string, id: string, input: GearInput, now: number): void {
  const item = checked(input);
  if (item.kind === 'machine') {
    assertUsedFeaturesKept(db, ownerId, id, item.spec as MachineSpec);
    // A low bar phase switched off leaves the machine.
    const spec = item.spec as MachineSpec;
    item.spec = { ...spec, features: withoutRetiredPhases(spec.features) };
  }
  const result = db
    .update(gear)
    .set({ name: item.name, spec: item.spec, updatedAt: now })
    .where(
      and(
        eq(gear.id, id),
        eq(gear.ownerId, ownerId),
        eq(gear.kind, item.kind),
        isNull(gear.archivedAt)
      )
    )
    .run();
  if (result.changes === 0) throw new GearRejected(['gear: not found']);
}

/**
 * Archives gear: it leaves the Gear page and the pickers, past shots keep pointing to it. An item
 * My setup uses is not archived. Null when it is not yours.
 */
export function archiveGear(
  db: Db,
  ownerId: string,
  id: string,
  now: number
): 'archived' | 'in_my_setup' | null {
  if (!loadGear(db, ownerId, id)) return null;
  if (defaultsOf(settingsOf(db, ownerId)).has(id)) return 'in_my_setup';
  db.update(gear)
    .set({ archivedAt: now, updatedAt: now })
    .where(and(eq(gear.id, id), eq(gear.ownerId, ownerId)))
    .run();
  return 'archived';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The Library page's two short lines per section. */
export function loadLibrary(
  db: Queryable,
  ownerId: string,
  now: number
): { beans: string[]; gear: string[]; puckPrep: string[]; tags: string[] } {
  const settings = settingsOf(db, ownerId);
  const timeZone = settings?.timeZone ?? 'UTC';

  const beans = db.select().from(bean).where(eq(bean.ownerId, ownerId)).all();
  const open = beans.filter((b) => b.status === 'open');
  const freshest =
    open.length > 0 ? Math.min(...open.map((b) => roastAgeDays(b.roastDate, now, timeZone))) : null;

  const items = db
    .select({ id: gear.id, name: gear.name })
    .from(gear)
    .where(and(eq(gear.ownerId, ownerId), isNull(gear.archivedAt)))
    .all();
  const named = (id: string | null | undefined) => items.find((g) => g.id === id)?.name;
  const inUse = [named(settings?.defaultMachineId), named(settings?.defaultGrinderId)].filter(
    (n) => n
  );

  const routines = db
    .select({ id: routine.id, name: routine.name })
    .from(routine)
    .where(and(eq(routine.ownerId, ownerId), isNull(routine.archivedAt)))
    .all();
  const steps = db
    .select({ n: count() })
    .from(prepStep)
    .where(and(eq(prepStep.ownerId, ownerId), isNull(prepStep.archivedAt)))
    .get()!.n;
  const usedRoutine = routines.find((r) => r.id === settings?.defaultRoutineId)?.name;

  const tagCount = db
    .select({ n: count() })
    .from(tag)
    .where(and(eq(tag.ownerId, ownerId), isNull(tag.archivedAt)))
    .get()!.n;
  const mostUsed = db
    .select({ name: tag.name, n: count() })
    .from(shotTag)
    .innerJoin(tag, eq(tag.id, shotTag.tagId))
    .where(and(eq(tag.ownerId, ownerId), isNull(tag.archivedAt)))
    .groupBy(tag.id)
    .orderBy(desc(count()), asc(tag.name))
    .get();

  const lines = (...l: (string | null | undefined)[]) => l.filter((x): x is string => !!x);
  return {
    beans: lines(
      `${open.length} open · ${beans.length - open.length} finished`,
      freshest !== null ? `Freshest: ${plural(freshest, 'day')}` : null
    ),
    gear: lines(plural(items.length, 'item'), inUse.length > 0 ? inUse.join(' · ') : null),
    puckPrep: lines(
      `${plural(routines.length, 'routine')} · ${plural(steps, 'step')}`,
      usedRoutine ? `In use: ${usedRoutine}` : null
    ),
    tags: lines(plural(tagCount, 'flavor note'), mostUsed ? `Most used: ${mostUsed.name}` : null)
  };
}

/** Your machines (not archived) with their group size, for a basket's fit check. */
export function loadMachineSizes(
  db: Queryable,
  ownerId: string
): { name: string; groupSizeMm?: number }[] {
  return db
    .select({ name: gear.name, spec: gear.spec })
    .from(gear)
    .where(and(eq(gear.ownerId, ownerId), eq(gear.kind, 'machine'), isNull(gear.archivedAt)))
    .orderBy(asc(gear.createdAt), asc(gear.id))
    .all()
    .map((m) => ({ name: m.name, groupSizeMm: (m.spec as MachineSpec).groupSizeMm }));
}
