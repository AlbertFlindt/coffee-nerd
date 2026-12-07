import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/connection.ts';
import { archivedCount } from '#lib/server/db/archived.ts';
import { loadGearOverview } from '#lib/server/db/gear.ts';
import type { PageServerLoad } from './$types';

// Gear: one row per brew method, then the grinders every method shares.
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) error(401);
  const db = getDb();
  return {
    sections: loadGearOverview(db, locals.user.id),
    archived: archivedCount(db, locals.user.id, 'gear')
  };
};
