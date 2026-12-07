// Shot facts (docs/SPEC.md §5): the `shot_facts` view read for one account, with what needs the user's
// time zone or the units module added: the ratio, the local day, the week and the roast age.
import { brewerFeatures, methodOfBrewer, ratioWater, type BrewMethod } from '../../domain/method';
import { and, asc, eq, getViewSelectedFields, gte, inArray, lt, type SQL } from 'drizzle-orm';
import { localDate, localHour, ratio, roastAgeDays } from '../../domain/bean';
import type { SetupSnapshot } from '../../domain/schemas';
import type { Thousandths } from '../../domain/units';
import type { Queryable } from '../db/client';
import { gear, prepStep, shotFacts, shotTag, tag } from '../db/schema';
import { FAMILIES, type Family } from '../../domain/tags';
import type { DimensionContext } from './registry';

export type ShotFact = {
  shotId: string;
  recipeId: string;
  beanId: string;
  beanName: string;
  machineId: string;
  /** The recipe's brew method (docs/SPEC.md §4.9). */
  method: BrewMethod;
  grinderId: string;
  grinderName: string;
  /** The grinder's dial step, for showing a grind with the right decimals. */
  grindStep: Thousandths;
  basketId: string | null;
  basketName: string | null;
  routineId: string | null;
  routineName: string | null;
  brewedAt: number;
  /** "2026-10-17" in the user's time zone (docs/SPEC.md §1.8). */
  localDay: string;
  /** The Monday that starts the shot's week, "2026-10-12", in the user's time zone. */
  week: string;
  /** The hour on the clock it was brewed, 0–23, in the user's time zone. */
  localHour: number;
  roastAgeDays: number;
  /** Taste: null when not rated or not set, never 0. */
  score: number | null;
  balance: number | null;
  body: number | null;
  sweetness: number | null;
  aftertaste: number | null;
  dose: Thousandths;
  yield: Thousandths | null;
  time: Thousandths | null;
  /** The yield to the dose for espresso; the water to the dose for another method. */
  ratio: Thousandths | null;
  grind: Thousandths;
  recipeDose: Thousandths;
  process: 'washed' | 'natural' | 'honey' | 'anaerobic' | 'other' | null;
  countryCode: string | null;
  roaster: string | null;
  roastLevel: 'light' | 'medium_light' | 'medium' | 'dark' | null;
  /** The flavor families of the shot's notes, each once, in the Tags screen's order; empty without notes. */
  families: Family[];
  /** How many shots the recipe has, for "reused recipes only". */
  recipeShots: number;
  setup: SetupSnapshot;
};

export type FactFilters = {
  beanId?: string;
  /** Any of these beans: the bags of one bean on Home. */
  beanIds?: readonly string[];
  recipeId?: string;
  method?: BrewMethod;
  /** Brewed at or after this UTC time. */
  from?: number;
  /** Brewed before this UTC time. */
  to?: number;
};

/** The account's shots as facts, oldest first. Another account's shots never appear. */
export function loadShotFacts(
  db: Queryable,
  ownerId: string,
  timeZone: string,
  filters: FactFilters = {}
): ShotFact[] {
  // The account is the filter, not a fact.
  const { ownerId: owner, ...columns } = getViewSelectedFields(shotFacts);
  const where: SQL[] = [eq(owner, ownerId)];
  if (filters.beanId !== undefined) where.push(eq(shotFacts.beanId, filters.beanId));
  if (filters.beanIds !== undefined) where.push(inArray(shotFacts.beanId, [...filters.beanIds]));
  if (filters.recipeId !== undefined) where.push(eq(shotFacts.recipeId, filters.recipeId));
  if (filters.method !== undefined) where.push(eq(shotFacts.method, filters.method));
  if (filters.from !== undefined) where.push(gte(shotFacts.brewedAt, filters.from));
  if (filters.to !== undefined) where.push(lt(shotFacts.brewedAt, filters.to));
  const rows = db
    .select(columns)
    .from(shotFacts)
    .where(and(...where))
    .orderBy(asc(shotFacts.brewedAt), asc(shotFacts.shotId))
    .all();
  // Each shot's flavor families, from its notes (archived notes included: they were tasted).
  const familiesOf = new Map<string, Set<Family>>();
  for (const { shotId, family } of db
    .select({ shotId: shotTag.shotId, family: tag.family })
    .from(shotTag)
    .innerJoin(tag, eq(tag.id, shotTag.tagId))
    .where(eq(tag.ownerId, ownerId))
    .all())
    familiesOf.set(shotId, (familiesOf.get(shotId) ?? new Set()).add(family));
  const ordered = (shotId: string) =>
    FAMILIES.map((f) => f.family).filter((f) => familiesOf.get(shotId)?.has(f));
  return rows.map(({ roastDate, ...row }) => {
    const localDay = localDate(row.brewedAt, timeZone);
    return {
      ...row,
      families: ordered(row.shotId),
      localDay,
      week: mondayOf(localDay),
      localHour: localHour(row.brewedAt, timeZone),
      roastAgeDays: roastAgeDays(roastDate, row.brewedAt, timeZone),
      ratio: ratio(ratioWater(row.method, row.setup.features, row.yield), row.dose)
    };
  });
}

/** The Monday on or before a calendar date; weeks start on Monday (docs/SPEC.md §1.8). */
export function mondayOf(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // getUTCDay: Sunday 0 … Saturday 6; Monday is 6 days back from Sunday.
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return date.toISOString().slice(0, 10);
}

/** What groups need to be worded: list step options and machine features (archived ones included). */
export function loadDimensionContext(db: Queryable, ownerId: string): DimensionContext {
  const steps = db
    .select({ id: prepStep.id, setting: prepStep.setting })
    .from(prepStep)
    .where(eq(prepStep.ownerId, ownerId))
    .all();
  const stepOptions: DimensionContext['stepOptions'] = {};
  for (const { id, setting } of steps)
    if (setting.kind === 'choice')
      stepOptions[id] = Object.fromEntries(setting.options.map((o) => [o.id, o.label]));
  const machines = db
    .select({ id: gear.id, kind: gear.kind, spec: gear.spec })
    .from(gear)
    .where(eq(gear.ownerId, ownerId))
    .all();
  // Every brewer's features, by id: a machine's own, or its method's.
  const machineFeatures = Object.fromEntries(
    machines
      .filter(({ kind }) => methodOfBrewer(kind) !== null)
      .map(({ id, kind, spec }) => [id, brewerFeatures(kind, spec)])
  );
  return { stepOptions, machineFeatures };
}
