// The administrator: the accounts with `is_admin` (docs/SPEC.md §3, `user`). Every administrator page
// and action checks it on the server; hiding the way there is never the only guard.
import { asc, sql } from 'drizzle-orm';
import { error } from '@sveltejs/kit';
import type { Queryable } from '../db/client';
import { shot, user } from '../db/schema';
import type { SignedInUser } from './session';

/** What a 403 says when another account opens an administrator page. */
export const ADMINISTRATOR_PAGE = 'Only the administrator can open this page.';

/**
 * The signed-in administrator; 401 when no one is signed in, 403 for any other account, saying
 * `refusal` (a page's by default; a download or an action says what it refused).
 */
export function requireAdministrator(
  signedIn: SignedInUser | null,
  refusal = ADMINISTRATOR_PAGE
): SignedInUser {
  if (!signedIn) error(401);
  if (!signedIn.isAdmin) error(403, refusal);
  return signedIn;
}

export type AccountRow = {
  id: string;
  name: string;
  isAdmin: boolean;
  /** Has not yet replaced the one-time password the administrator gave it. */
  mustChangePassword: boolean;
  /** How many shots its journal holds: what "Remove account and journal" would delete. */
  shots: number;
};

/**
 * Every account on the server, oldest first. For the administrator only: names and how many shots
 * each journal holds (said before removing one), nothing else of a journal.
 */
export function listAccounts(db: Queryable): AccountRow[] {
  return db
    .select({
      id: user.id,
      name: user.name,
      isAdmin: user.isAdmin,
      mustChangePassword: user.mustChangePassword,
      shots: sql<number>`(select count(*) from ${shot} where ${shot.ownerId} = ${user.id})`
    })
    .from(user)
    .orderBy(asc(user.createdAt), asc(user.id))
    .all();
}
