// The Insights page (screens 23–25): the data basis for the header and every card, for one account.
import { and, desc, eq, inArray } from 'drizzle-orm';
import { localDate } from '../../domain/bean';
import type { InsightCard } from '../../domain/insights';
import { BREW_METHODS, DEFAULT_METHOD, type BrewMethod } from '../../domain/method';
import type { Queryable } from '../db/client';
import { homeBeans } from '../db/home';
import { bean, userSettings } from '../db/schema';
import { evaluateInsights, type InsightContext } from './definitions';
import { loadDimensionContext, loadShotFacts, mondayOf } from './facts';

export type InsightsPage = {
  /** The brew method shown: the one asked for if it has shots, else the one brewed last. */
  method: BrewMethod;
  /** Methods with shots, in their fixed order; a choice is offered with more than one. */
  methods: BrewMethod[];
  /** Every shot and every bean with a shot of the method, unrated ones too. */
  shots: number;
  beans: number;
  cards: InsightCard[];
};

/** The weekly line covers the last 12 weeks. */
const WEEKS = 12;

export function loadInsights(
  db: Queryable,
  ownerId: string,
  now: number,
  asked?: BrewMethod
): InsightsPage {
  const settings = db.select().from(userSettings).where(eq(userSettings.userId, ownerId)).get();
  if (!settings) throw new Error('Signed-in user without settings');
  // Every card reads one method's shots: a cold brew's ratio or score says nothing about espresso.
  const every = loadShotFacts(db, ownerId, settings.timeZone);
  const methods = BREW_METHODS.filter((m) => every.some((f) => f.method === m));
  const method =
    asked !== undefined && methods.includes(asked)
      ? asked
      : (every.at(-1)?.method ?? DEFAULT_METHOD);
  const facts = every.filter((f) => f.method === method);

  const thisWeek = mondayOf(localDate(now, settings.timeZone));
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const [year, month, day] = thisWeek.split('-').map(Number);
    return new Date(Date.UTC(year, month - 1, day - 7 * (WEEKS - 1 - i)))
      .toISOString()
      .slice(0, 10);
  });

  const home = homeBeans(db, ownerId).current;
  // The bag card reads the last finished bag with shots, else the bean on Home.
  const brewed = [...new Set(facts.map((f) => f.beanId))];
  const finished =
    brewed.length === 0
      ? undefined
      : db
          .select({ id: bean.id, name: bean.name })
          .from(bean)
          .where(
            and(eq(bean.ownerId, ownerId), eq(bean.status, 'finished'), inArray(bean.id, brewed))
          )
          .orderBy(desc(bean.finishedAt))
          .limit(1)
          .get();
  const context: InsightContext = {
    weeks,
    today: localDate(now, settings.timeZone),
    reportBean: finished
      ? { ...finished, finished: true }
      : home
        ? { id: home.id, name: home.name, finished: false }
        : null,
    homeBean: home ? { id: home.id, name: home.name } : null,
    method
  };
  return {
    method,
    methods,
    shots: facts.length,
    beans: new Set(facts.map((f) => f.beanId)).size,
    cards: evaluateInsights(facts, loadDimensionContext(db, ownerId), context)
  };
}
