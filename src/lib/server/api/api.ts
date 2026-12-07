// The read-only API (docs/SPEC.md §8): one token per account, for Home Assistant and other tools on the
// home network. It reads the bean on Home and the last shot; it changes nothing but the token's
// "last used" time.
import { createHash, randomBytes } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { gramsLeft, roastAgeDays } from '../../domain/bean';
import { brewValues, type BrewMethod } from '../../domain/method';
import { fromThousandths, type Thousandths } from '../../domain/units';
import type { Db, Queryable } from '../db/client';
import { homeBeans } from '../db/home';
import { apiToken, bean, recipe, shot, userSettings } from '../db/schema';

/** Tokens start with "cn_", so one pasted somewhere says what it is for. */
const PREFIX = 'cn_';
const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** A new token for the account, replacing its old one. Returned once; only its hash is kept. */
export function createApiToken(db: Db, userId: string, now: number): string {
  const token = PREFIX + randomBytes(32).toString('base64url');
  db.transaction((tx) => {
    tx.delete(apiToken).where(eq(apiToken.userId, userId)).run();
    tx.insert(apiToken)
      .values({ tokenHash: hashToken(token), userId, createdAt: now })
      .run();
  });
  return token;
}

/** Revokes the account's token; false when it had none. */
export function revokeApiToken(db: Db, userId: string): boolean {
  return db.delete(apiToken).where(eq(apiToken.userId, userId)).run().changes > 0;
}

/** When the account's token was made and last used, for Settings; null without one. */
export function apiTokenState(
  db: Queryable,
  userId: string
): { createdAt: number; lastUsedAt: number | null } | null {
  return (
    db
      .select({ createdAt: apiToken.createdAt, lastUsedAt: apiToken.lastUsedAt })
      .from(apiToken)
      .where(eq(apiToken.userId, userId))
      .get() ?? null
  );
}

/** The account a token reads, noting the use; null for a token no account has. */
export function userByApiToken(db: Db, token: string, now: number): { id: string } | null {
  if (!token.startsWith(PREFIX)) return null;
  const row = db
    .update(apiToken)
    .set({ lastUsedAt: now })
    .where(eq(apiToken.tokenHash, hashToken(token)))
    .returning({ id: apiToken.userId })
    .get();
  return row ?? null;
}

export type ApiSummary = {
  /** The bean on Home (the one "+" starts from); null without an open bean. */
  bean: {
    id: string;
    name: string;
    roaster: string | null;
    roastDate: string;
    roastAgeDays: number;
    /** Grams left in the bag; null without a bag weight. */
    gramsLeft: number | null;
    shots: number;
  } | null;
  /** The account's latest shot of any bean; null before the first. Grams, seconds and hours. */
  lastShot: {
    id: string;
    brewedAt: string;
    bean: string;
    method: BrewMethod;
    grind: number;
    dose: number;
    yield: number | null;
    water: number | null;
    time: number | null;
    steep: number | null;
    score: number | null;
  } | null;
};

const plain = (value: Thousandths | null) => (value === null ? null : fromThousandths(value));

export function apiSummary(db: Queryable, userId: string, now: number): ApiSummary {
  const settings = db
    .select({ timeZone: userSettings.timeZone })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .get();
  if (!settings) throw new Error('Account without settings');

  const current = homeBeans(db, userId).current;
  let summaryBean: ApiSummary['bean'] = null;
  if (current) {
    // Grams left as on Home: this bag's doses against its weight.
    const doses = db
      .select({ dose: shot.dose })
      .from(shot)
      .innerJoin(recipe, eq(recipe.id, shot.recipeId))
      .where(and(eq(shot.ownerId, userId), eq(recipe.beanId, current.id)))
      .all()
      .map((s) => s.dose);
    summaryBean = {
      id: current.id,
      name: current.name,
      roaster: current.roaster || null,
      roastDate: current.roastDate,
      roastAgeDays: roastAgeDays(current.roastDate, now, settings.timeZone),
      gramsLeft: plain(gramsLeft(current.bagWeight, doses)),
      shots: doses.length
    };
  }

  const last = db
    .select({ shot, recipe, beanName: bean.name })
    .from(shot)
    .innerJoin(recipe, eq(recipe.id, shot.recipeId))
    .innerJoin(bean, eq(bean.id, recipe.beanId))
    .where(eq(shot.ownerId, userId))
    .orderBy(desc(shot.brewedAt), desc(shot.id))
    .limit(1)
    .get();
  let lastShot: ApiSummary['lastShot'] = null;
  if (last) {
    const { shot: s, recipe: r } = last;
    const brew = brewValues(r.method, r.setup.features);
    lastShot = {
      id: s.id,
      brewedAt: new Date(s.brewedAt).toISOString(),
      bean: last.beanName,
      method: r.method,
      grind: fromThousandths(r.grind),
      dose: fromThousandths(s.dose),
      yield: plain(s.yield),
      water: plain(brew.water),
      time: plain(s.time),
      steep: plain(brew.steep),
      score: s.score
    };
  }
  return { bean: summaryBean, lastShot };
}
