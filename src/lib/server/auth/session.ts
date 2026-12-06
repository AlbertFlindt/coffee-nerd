// Sign-in sessions: you stay signed in until you sign out; each visit renews the session, and it
// ends after a year without use. Only a SHA-256 of the cookie token is stored.
import { createHash, randomBytes } from 'node:crypto';
import { and, eq, gt, ne } from 'drizzle-orm';
import type { Db, Queryable } from '../db/client';
import { session, user } from '../db/schema';
import { isHttps } from './csrf';

export const SESSION_COOKIE = 'session';
export const SESSION_LIFETIME = 365 * 86_400_000;
/** Renew at most once a day, so a visit does not write to the database on every request. */
const RENEW_AFTER = 86_400_000;

/**
 * The signed-in account, read afresh on every request; `isAdmin` marks the administrator, and
 * `mustChangePassword` an account that signed in with a one-time password (docs/SPEC.md §3).
 */
export type SignedInUser = {
  id: string;
  name: string;
  isAdmin: boolean;
  mustChangePassword: boolean;
};

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

/** Starts a session and returns the token for the cookie. */
export function createSession(db: Db, userId: string, now: number): string {
  const token = randomBytes(32).toString('base64url');
  db.insert(session)
    .values({
      id: hashToken(token),
      userId,
      expiresAt: now + SESSION_LIFETIME,
      createdAt: now,
      updatedAt: now
    })
    .run();
  return token;
}

/** The signed-in user for a cookie token, renewing the session; null when unknown or expired. */
export function validateSession(db: Db, token: string, now: number): SignedInUser | null {
  const id = hashToken(token);
  const row = db
    .select({
      userId: user.id,
      name: user.name,
      isAdmin: user.isAdmin,
      mustChangePassword: user.mustChangePassword,
      expiresAt: session.expiresAt
    })
    .from(session)
    .innerJoin(user, eq(session.userId, user.id))
    .where(eq(session.id, id))
    .get();
  if (!row) return null;
  if (row.expiresAt <= now) {
    db.delete(session).where(eq(session.id, id)).run();
    return null;
  }
  if (row.expiresAt - now < SESSION_LIFETIME - RENEW_AFTER) {
    db.update(session)
      .set({ expiresAt: now + SESSION_LIFETIME, updatedAt: now })
      .where(and(eq(session.id, id), gt(session.expiresAt, now)))
      .run();
  }
  return {
    id: row.userId,
    name: row.name,
    isAdmin: row.isAdmin,
    mustChangePassword: row.mustChangePassword
  };
}

export function signOut(db: Db, token: string): void {
  db.delete(session)
    .where(eq(session.id, hashToken(token)))
    .run();
}

/**
 * Ends every session of the user but this device's (its cookie token; null ends them all), e.g. after
 * changing the password in Settings.
 */
export function signOutOtherDevices(db: Queryable, userId: string, keep: string | null): void {
  db.delete(session)
    .where(
      keep === null
        ? eq(session.userId, userId)
        : and(eq(session.userId, userId), ne(session.id, hashToken(keep)))
    )
    .run();
}

/** Ends every session of the user, e.g. after a password reset. */
export function signOutEverywhere(db: Queryable, userId: string): void {
  db.delete(session).where(eq(session.userId, userId)).run();
}

/** Cookie settings: not readable by scripts, sent on normal navigation, secure when served over https. */
export function sessionCookieOptions(request: Request) {
  return {
    path: '/',
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: isHttps(request),
    maxAge: SESSION_LIFETIME / 1000
  };
}
