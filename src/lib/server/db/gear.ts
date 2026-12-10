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
import {
  brewerKind,
  cardFeatures,
  holderKind,
  methodFeatures,
  setupFeatures,
  type BrewMethod
} from '../../domain/method';
import { SECTION_KINDS, type GearSection } from '../../domain/gear-section';
import { setupDetail } from '../../domain/shot-form';
import { decimalsFor, formatQuantity } from '../../domain/units';
import type { Db, Queryable } from './client';
import { newId } from './ids';
import {
  bean,
  gear,
  methodSetup,
  prepStep,
  recipe,
  routine,
  shotTag,
  tag,
  userSettings
} from './schema';
import { setupUses } from './setup-uses';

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

export type SetupValue = { label: string; value: string; unit: string | null };

/** A My setup card: what a method's new beans start from. */
export type MySetupCard = {
  /** The machine, brewer or dripper. */
  machine: string;
  grinder: string;
  /** The basket or filter. */
  basket: string | null;
  routine: string | null;
  /** Dose, Yield and Grind as Metrics; a brew's water where espresso's yield is. */
  values: SetupValue[];
  /** "93 °C · Flat 9.0 bar · Preinfusion 4 s" */
  setup: string;
};

export type GearPage = {
  /** The My setup card; null until My setup has a machine and a grinder. */
  mySetup: MySetupCard | null;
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
  const defaults = setupUses(db, ownerId).gear;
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

/** A section's page: its My setup card (not for grinders) and its gear by kind. */
export type GearSectionPage = {
  section: GearSection;
  /** Null until the method's My setup is saved; always null for grinders. */
  mySetup: MySetupCard | null;
  groups: { kind: Kind; rows: GearRow[] }[];
};

/** The Gear page: each section with two short lines. */
export function loadGearOverview(
  db: Queryable,
  ownerId: string
): { section: GearSection; lines: string[] }[] {
  const rows = db
    .select({ kind: gear.kind, name: gear.name, id: gear.id })
    .from(gear)
    .where(and(eq(gear.ownerId, ownerId), isNull(gear.archivedAt)))
    .orderBy(asc(gear.createdAt), asc(gear.id))
    .all();
  const uses = setupUses(db, ownerId);
  const words: Record<Kind, [string, string]> = {
    machine: ['machine', 'machines'],
    basket: ['basket', 'baskets'],
    dripper: ['dripper', 'drippers'],
    filter: ['filter', 'filters'],
    brewer: ['brewer', 'brewers'],
    grinder: ['grinder', 'grinders']
  };
  return (['espresso', 'pour_over', 'cold_brew', 'grinders'] as const).map((section) => {
    const counts = (SECTION_KINDS[section] as readonly Kind[])
      .map((kind) => [kind, rows.filter((r) => r.kind === kind).length] as const)
      .filter(([, n]) => n > 0)
      .map(([kind, n]) => plural(n, ...words[kind]))
      .join(' · ');
    if (section === 'grinders') {
      const inUse = rows
        .filter((r) => r.kind === 'grinder' && uses.gear.has(r.id))
        .map((r) => r.name);
      return {
        section,
        lines: [
          counts || 'No grinders yet',
          inUse.length ? `In use: ${inUse.join(' · ')}` : null
        ].filter((l): l is string => !!l)
      };
    }
    const brewer = SECTION_KINDS[section][0];
    const has = rows.some((r) => r.kind === brewer);
    const setUp = uses.setUp.has(section);
    return {
      section,
      lines: [
        counts || `No ${words[brewer][0]} yet`,
        has ? (setUp ? 'My setup ready' : 'My setup not set up yet') : null
      ].filter((l): l is string => !!l)
    };
  });
}

/** One section's page; archived gear is left out. The Default chip marks what its My setup uses. */
export function loadGearSection(
  db: Queryable,
  ownerId: string,
  section: GearSection
): GearSectionPage {
  const uses = setupUses(db, ownerId);
  const defaults =
    section === 'grinders' ? uses.gear : (uses.gearByMethod.get(section) ?? new Set());
  const rows = db
    .select()
    .from(gear)
    .where(and(eq(gear.ownerId, ownerId), isNull(gear.archivedAt)))
    .orderBy(asc(gear.createdAt), asc(gear.id))
    .all();
  return {
    section,
    mySetup:
      section === 'grinders' ? null : mySetupCard(db, ownerId, settingsOf(db, ownerId), section),
    groups: (SECTION_KINDS[section] as readonly Kind[]).map((kind) => ({
      kind,
      rows: rows
        .filter((r) => r.kind === kind)
        .map((r) => ({
          id: r.id,
          name: r.name,
          summary: summaryOf(kind, r.spec),
          isDefault: defaults.has(r.id)
        }))
    }))
  };
}

/** What the method's My setup card shows; espresso's from `user_settings`, another's from `method_setup`. */
function mySetupCard(
  db: Queryable,
  ownerId: string,
  settings: ReturnType<typeof settingsOf>,
  method: BrewMethod = 'espresso'
): MySetupCard | null {
  if (method !== 'espresso') return methodSetupCard(db, ownerId, settings, method);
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
  const grams = (label: string, value: number, step: number): SetupValue => ({
    label,
    value: formatQuantity(value, { decimals: Math.max(1, decimalsFor(value, step)) }),
    unit: 'g'
  });
  const step = (grinder.spec as GrinderSpec).dial.step;
  const values = [
    settings.defaultDose !== null ? grams('Dose', settings.defaultDose, settings.doseStep) : null,
    settings.defaultYield !== null
      ? grams('Yield', settings.defaultYield, settings.yieldStep)
      : null,
    settings.defaultGrind !== null
      ? {
          label: 'Grind',
          value: formatQuantity(settings.defaultGrind, {
            decimals: decimalsFor(settings.defaultGrind, step)
          }),
          unit: null
        }
      : null
  ].filter((v) => v !== null);
  return {
    machine: machine.name,
    grinder: grinder.name,
    basket: basket?.name ?? null,
    routine: r?.name ?? null,
    values,
    setup: setupDetail(
      { features: settings.defaultFeatures as never, routine: null },
      (machine.spec as MachineSpec).features
    )
  };
}

function methodSetupCard(
  db: Queryable,
  ownerId: string,
  settings: ReturnType<typeof settingsOf>,
  method: Exclude<BrewMethod, 'espresso'>
): MySetupCard | null {
  const own = db
    .select()
    .from(methodSetup)
    .where(and(eq(methodSetup.userId, ownerId), eq(methodSetup.method, method)))
    .get();
  if (!own) return null;
  const named = (id: string | null) =>
    id
      ? db
          .select({ name: gear.name, spec: gear.spec, kind: gear.kind })
          .from(gear)
          .where(and(eq(gear.id, id), eq(gear.ownerId, ownerId)))
          .get()
      : undefined;
  const brewer = named(own.brewerId);
  const grinder = named(own.grinderId);
  if (!brewer || !grinder || brewer.kind !== brewerKind(method)) return null;
  const holder = holderKind(method) ? named(own.holderId) : undefined;
  const r = own.routineId
    ? db
        .select({ name: routine.name })
        .from(routine)
        .where(and(eq(routine.id, own.routineId), eq(routine.ownerId, ownerId)))
        .get()
    : undefined;
  const doseStep = settings?.doseStep ?? 100;
  const dialStep = (grinder.spec as GrinderSpec).dial.step;
  const cards = methodFeatures(method).filter((f) => cardFeatures(method).includes(f.key));
  const values: SetupValue[] = [
    {
      label: 'Dose',
      value: formatQuantity(own.dose, { decimals: Math.max(1, decimalsFor(own.dose, doseStep)) }),
      unit: 'g'
    },
    ...cards
      .filter((f) => own.features[f.key]?.on && own.features[f.key].value !== undefined)
      .map((f) => ({
        label: f.label,
        value: trimmedQuantity(own.features[f.key].value!, undefined),
        unit: f.value.kind === 'number' ? f.value.unit : f.value.kind === 'seconds' ? 's' : null
      })),
    {
      label: 'Grind',
      value: formatQuantity(own.grind, { decimals: decimalsFor(own.grind, dialStep) }),
      unit: null
    }
  ];
  return {
    machine: brewer.name,
    grinder: grinder.name,
    basket: holder?.name ?? null,
    routine: r?.name ?? null,
    values,
    setup: setupDetail({ features: own.features, routine: null }, setupFeatures(method))
  };
}

/** "250 g", "18 h": whole numbers without decimals, others with as many as they have. */
function trimmedQuantity(value: number, unit: string | undefined): string {
  return formatQuantity(value, { decimals: decimalsFor(value, 1000), unit });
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
    isDefault: setupUses(db, ownerId).gear.has(row.id),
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
  if (setupUses(db, ownerId).gear.has(id)) return 'in_my_setup';
  db.update(gear)
    .set({ archivedAt: now, updatedAt: now })
    .where(and(eq(gear.id, id), eq(gear.ownerId, ownerId)))
    .run();
  return 'archived';
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The Library page's two short lines per section. */
export type LibraryBag = {
  id: string;
  name: string;
  roaster: string | null;
  days: number;
  finished: boolean;
};

export function loadLibrary(
  db: Queryable,
  ownerId: string,
  now: number
): {
  beans: string[];
  /** The bags for Library's rail of BeanTiles: open ones newest first, then finished ones. */
  bags: LibraryBag[];
  gear: string[];
  brewPrep: string[];
  tags: string[];
} {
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
  const inSetup = setupUses(db, ownerId).routines;
  const usedRoutines = routines.filter((r) => inSetup.has(r.id)).map((r) => r.name);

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

  // Open bags newest first, then the most recently finished ones.
  const FINISHED_IN_RAIL = 8;
  const finished = beans
    .filter((b) => b.status !== 'open')
    .sort((a, b) => (b.finishedAt ?? b.updatedAt) - (a.finishedAt ?? a.updatedAt))
    .slice(0, FINISHED_IN_RAIL);
  const bags: LibraryBag[] = [
    ...open.toSorted((a, b) => b.createdAt - a.createdAt || (b.id < a.id ? -1 : 1)),
    ...finished
  ].map((b) => ({
    id: b.id,
    name: b.name,
    roaster: b.roaster,
    days: roastAgeDays(b.roastDate, now, timeZone),
    finished: b.status !== 'open'
  }));

  const lines = (...l: (string | null | undefined)[]) => l.filter((x): x is string => !!x);
  return {
    bags,
    beans: lines(
      `${open.length} open · ${beans.length - open.length} finished`,
      freshest !== null ? `Freshest: ${plural(freshest, 'day')}` : null
    ),
    gear: lines(plural(items.length, 'item'), inUse.length > 0 ? inUse.join(' · ') : null),
    brewPrep: lines(
      `${plural(routines.length, 'routine')} · ${plural(steps, 'step')}`,
      usedRoutines.length > 0 ? `In use: ${usedRoutines.join(' · ')}` : null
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
