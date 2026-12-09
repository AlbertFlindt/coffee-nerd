// Home (screen 6): the bean on Home, its last shot, quick numbers and best recipe. Every query is
// scoped to the signed-in account.
import { and, desc, eq, inArray } from 'drizzle-orm';
import {
  beanIdentity,
  gramsLeft,
  bagLeftText,
  PROCESS_LABEL,
  roastAgeDays
} from '../../domain/bean';
import { bestRecipe, recipeScore } from '../../domain/best-recipe';
import type { RecipeMatch } from '../../domain/fingerprint';
import {
  dialInProgress,
  homeGraphId,
  lastShotValues,
  recipeConsistency,
  scoreByRoastAge,
  thisWeek,
  timeVsYield,
  type DialInGraph,
  type HomeGraphId,
  type ShotValue,
  type TimeYieldGraph,
  type Week,
  type WeekDay,
  weekDays
} from '../../domain/home';
import type { Axis, DotRow } from '../../domain/insights';
import { groupRecipes } from '../../domain/journal';
import { brewValues, DEFAULT_METHOD } from '../../domain/method';
import type { GrinderSpec } from '../../domain/schemas';
import { decimalsFor, formatQuantity, type Thousandths } from '../../domain/units';
import { loadShotFacts, type ShotFact } from '../insights/facts';
import type { Db, Queryable } from './client';
import { appState, bean, gear, recipe, shot, userSettings } from './schema';

export type HomeBean = {
  id: string;
  name: string;
  roaster: string | null;
  roastAgeDays: number;
  /** "18 g left" or "about 2 shots left" (docs/SPEC.md §4.6); null without a bag weight. */
  left: string | null;
};

export type HomeLastShot = {
  id: string;
  brewedAt: number;
  score: number | null;
  /** The score of the recipe's latest rated shot before this one, the faint marker of the Rate sheet. */
  previousScore: number | null;
  /** "Grind 1.6", "Time 25.5 s" … in two fixed columns. */
  values: ShotValue[];
  /** The recipe tag as it was when the shot was brewed. */
  recipeTag: RecipeMatch;
};

export type Home =
  | { state: 'no-bean' }
  | {
      state: 'ready';
      /** `label`: the bean pill, "Guji Hambela · Natural" as on the shot form's bean card. */
      bean: HomeBean & { label: string };
      /** Open beans for the bean sheet's BeanTiles, newest first. */
      openBeans: HomeBean[];
      lastShot: HomeLastShot | null;
      /** This bean's shots since Monday, and per day for the WeekBars. */
      week: Week & { days: WeekDay[] };
      /** The best recipe as a BestScore: "7.6" over "± 0.5", or "8" over "1 rated"; null without a rated shot. */
      best: { average: string; note: string } | null;
      /** The graph chip chosen last; Dial-in at first. */
      graphChoice: HomeGraphId;
      /** Dial-in progress; null with fewer than 2 rated shots. */
      graph: DialInGraph | null;
      /** How many of this bean's shots are rated, for what the graph still needs. */
      ratedShots: number;
      /**
       * The other graphs read every bag of this bean (same name and roaster, as in the Journal).
       * Time vs. yield: null with fewer than 2 shots with a time and a yield.
       */
      timeYield: TimeYieldGraph | null;
      /** Roast age: null without 2 ranges of days since roast with 2 rated shots each. */
      roastAge: { rows: DotRow[]; axis: Axis } | null;
      /** Consistency: null without a recipe brewed 3 times with a time. */
      consistency: { rows: DotRow[]; axis: Axis } | null;
      timeZone: string;
    };

/**
 * The open beans, newest first, and the bean Home and "+" share: the current bean while it is
 * open, otherwise the newest open bean. None without an open bean. Insights uses it too.
 */
export function homeBeans(db: Queryable, ownerId: string) {
  const open = db
    .select()
    .from(bean)
    .where(and(eq(bean.ownerId, ownerId), eq(bean.status, 'open')))
    .orderBy(desc(bean.createdAt), desc(bean.id))
    .all();
  const state = db.select().from(appState).where(eq(appState.userId, ownerId)).get();
  return {
    open,
    current: open.find((b) => b.id === state?.currentBeanId) ?? open[0],
    graph: state?.homeGraph ?? null
  };
}

/**
 * Home for the bean Home and "+" share: the current bean while it is open, otherwise the newest
 * open bean, as on the shot form. With no open bean, Home has nothing to show for one.
 */
export function loadHome(db: Queryable, ownerId: string, now: number): Home {
  const settings = db.select().from(userSettings).where(eq(userSettings.userId, ownerId)).get();
  if (!settings) throw new Error('Signed-in user without settings');
  const { timeZone } = settings;
  const { open, current, graph } = homeBeans(db, ownerId);
  if (!current) return { state: 'no-bean' };

  // Every open bag's doses, newest first, for what is left in it.
  const doses = db
    .select({ beanId: recipe.beanId, dose: shot.dose })
    .from(shot)
    .innerJoin(recipe, eq(recipe.id, shot.recipeId))
    .where(
      and(
        eq(shot.ownerId, ownerId),
        inArray(
          recipe.beanId,
          open.map((b) => b.id)
        )
      )
    )
    .orderBy(desc(shot.brewedAt), desc(shot.id))
    .all();
  const choice = (b: (typeof open)[number]): HomeBean => {
    const its = doses.filter((d) => d.beanId === b.id).map((d) => d.dose);
    return {
      id: b.id,
      name: b.name,
      roaster: b.roaster,
      roastAgeDays: roastAgeDays(b.roastDate, now, timeZone),
      left: bagLeftText(gramsLeft(b.bagWeight, its), its[0] ?? null)
    };
  };

  // This bean's shots, newest first, with their recipe and grinder for the values.
  const shots = db
    .select({
      id: shot.id,
      brewedAt: shot.brewedAt,
      recipeId: shot.recipeId,
      dose: shot.dose,
      yield: shot.yield,
      time: shot.time,
      score: shot.score,
      grind: recipe.grind,
      method: recipe.method,
      setup: recipe.setup,
      grinderSpec: gear.spec
    })
    .from(shot)
    .innerJoin(recipe, eq(recipe.id, shot.recipeId))
    .innerJoin(gear, eq(gear.id, recipe.grinderId))
    .where(and(eq(shot.ownerId, ownerId), eq(recipe.beanId, current.id)))
    .orderBy(desc(shot.brewedAt), desc(shot.id))
    .all();
  const steps = {
    dose: settings.doseStep,
    yield: settings.yieldStep,
    time: settings.timeStep
  };

  const last = shots[0];
  // Home follows the method brewed last with this bean, as "+" does (docs/SPEC.md §4.9): its best
  // recipe and graphs read only that method's shots; grams left and the week count every shot.
  const method = last?.method ?? DEFAULT_METHOD;
  const ofMethod = shots.filter((s) => s.method === method);
  let lastShot: HomeLastShot | null = null;
  if (last) {
    const earlier = shots.filter((s) => s.recipeId === last.recipeId).slice(1);
    lastShot = {
      id: last.id,
      brewedAt: last.brewedAt,
      score: last.score,
      previousScore: earlier.find((s) => s.score !== null)?.score ?? null,
      values: lastShotValues(
        { ...last, ...brewValues(last.method, last.setup.features) },
        {
          ...steps,
          grind: (last.grinderSpec as GrinderSpec).dial.step
        }
      ),
      recipeTag:
        earlier.length === 0
          ? { kind: 'new', changes: [] }
          : { kind: 'reused', shotCount: earlier.length }
    };
  }

  const best = bestOf(ofMethod);
  // Home's graphs read the same shot facts as Insights (docs/SPEC.md §5), oldest first.
  const bags = bagsOf(db, ownerId, current);
  const facts = loadShotFacts(db, ownerId, timeZone, { beanIds: bags, method });
  const newestFirst = facts.toReversed();

  return {
    state: 'ready',
    bean: {
      ...choice(current),
      label: current.process ? `${current.name} · ${PROCESS_LABEL[current.process]}` : current.name
    },
    openBeans: open.map(choice),
    lastShot,
    week: { ...thisWeek(shots, now, timeZone), days: weekDays(shots, now, timeZone) },
    best: best && { average: best.average, note: best.note },
    graphChoice: homeGraphId(graph),
    // Dial-in follows this bag: its recipes start again with each bag.
    graph: dialInProgress(newestFirst.filter((f) => f.beanId === current.id)),
    ratedShots: ofMethod.filter((s) => s.score !== null).length,
    timeYield: timeVsYield(newestFirst),
    roastAge: scoreByRoastAge(facts),
    consistency: consistencyOf(db, ownerId, newestFirst, best?.recipeId ?? null, steps.dose),
    timeZone
  };
}

/** Every bag of the bean: your beans with its name and roaster, open or finished. */
function bagsOf(
  db: Queryable,
  ownerId: string,
  current: { name: string; roaster: string | null }
): string[] {
  const identity = beanIdentity(current.name, current.roaster);
  return db
    .select({ id: bean.id, name: bean.name, roaster: bean.roaster })
    .from(bean)
    .where(eq(bean.ownerId, ownerId))
    .all()
    .filter((b) => beanIdentity(b.name, b.roaster) === identity)
    .map((b) => b.id);
}

/**
 * Consistency: the shot times of each recipe, the same recipe brewed from several bags as one (as
 * in the Journal's recipe filter), named "1.6 · 18.0 g" by the one brewed last. The best recipe's
 * group is amber.
 */
function consistencyOf(
  db: Queryable,
  ownerId: string,
  newestFirst: readonly ShotFact[],
  bestRecipeId: string | null,
  doseStep: Thousandths
) {
  const recipeIds = [...new Set(newestFirst.map((f) => f.recipeId))];
  if (recipeIds.length === 0) return null;
  const rows = db
    .select({
      id: recipe.id,
      machineId: recipe.machineId,
      fingerprint: recipe.fingerprint,
      dose: recipe.dose
    })
    .from(recipe)
    .where(and(eq(recipe.ownerId, ownerId), inArray(recipe.id, recipeIds)))
    .all();
  const byId = new Map(rows.map((r) => [r.id, r]));
  const groups = groupRecipes(recipeIds.map((id) => byId.get(id)!));
  return recipeConsistency(
    groups.map((group) => {
      const named = newestFirst.find((f) => f.recipeId === group.id)!;
      const grind = formatQuantity(named.grind, {
        decimals: decimalsFor(named.grind, named.grindStep)
      });
      const dose = formatQuantity(named.recipeDose, {
        decimals: Math.max(1, decimalsFor(named.recipeDose, doseStep)),
        unit: 'g'
      });
      return {
        label: `${grind} · ${dose}`,
        times: newestFirst.flatMap((f) =>
          group.ids.includes(f.recipeId) && f.time !== null ? [f.time] : []
        ),
        best: bestRecipeId !== null && group.ids.includes(bestRecipeId)
      };
    })
  );
}

/**
 * The graph chip chosen on Home, kept for next time. False for a graph Home doesn't have.
 */
export function chooseHomeGraph(db: Db, ownerId: string, graph: string, now: number): boolean {
  if (homeGraphId(graph) !== graph) return false;
  db.insert(appState)
    .values({ userId: ownerId, homeGraph: graph, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({ target: appState.userId, set: { homeGraph: graph, updatedAt: now } })
    .run();
  return true;
}

type BeanShot = { recipeId: string; brewedAt: number; score: number | null };

/** The bean's best recipe (docs/SPEC.md §4.3) as a BestScore: its average and spread. */
function bestOf(
  shots: readonly BeanShot[]
): { recipeId: string; average: string; note: string } | null {
  const recipeIds = [...new Set(shots.map((s) => s.recipeId))];
  const best = bestRecipe(
    recipeIds.map((recipeId) => ({
      recipeId,
      shots: shots.filter((s) => s.recipeId === recipeId)
    }))
  );
  if (!best) return null;
  const score = recipeScore(shots.filter((s) => s.recipeId === best.recipeId))!;
  return { recipeId: best.recipeId, ...score };
}

/**
 * The bean pill: one of your open beans becomes the bean Home shows and "+" starts from.
 * False when the bean is not one of your open beans.
 */
export function chooseHomeBean(db: Db, ownerId: string, beanId: string, now: number): boolean {
  const chosen = db
    .select({ id: bean.id })
    .from(bean)
    .where(and(eq(bean.id, beanId), eq(bean.ownerId, ownerId), eq(bean.status, 'open')))
    .get();
  if (!chosen) return false;
  db.insert(appState)
    .values({ userId: ownerId, currentBeanId: beanId, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: appState.userId,
      set: { currentBeanId: beanId, updatedAt: now }
    })
    .run();
  return true;
}
