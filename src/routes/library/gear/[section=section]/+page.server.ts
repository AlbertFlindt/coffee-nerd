import { error } from '@sveltejs/kit';
import { sectionOfSlug } from '#lib/domain/gear-section.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { loadGearSection } from '#lib/server/db/gear.ts';
import type { PageServerLoad } from './$types';

// A Gear section (screen 8): a brew method's My setup and its gear, or the grinders every method shares.
export const load: PageServerLoad = ({ locals, params }) => {
  if (!locals.user) error(401);
  const section = sectionOfSlug(params.section);
  if (!section) error(404);
  return { page: loadGearSection(getDb(), locals.user.id, section) };
};
