import { error, fail, redirect } from '@sveltejs/kit';
import {
  archiveGear,
  loadGear,
  loadMachineSizes,
  saveGear,
  usedFeatureKeys
} from '#lib/server/db/gear.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { sectionOf, sectionSlug } from '#lib/domain/gear-section.ts';
import { saveGearForm } from '#lib/server/gear-form.ts';
import type { Actions, PageServerLoad } from './$types';

// A gear page (screens 12, 15, 16) by its kind; saving or archiving goes back to its Gear section.
export const load: PageServerLoad = ({ locals, params }) => {
  if (!locals.user) error(401);
  const db = getDb();
  const item = loadGear(db, locals.user.id, params.id);
  if (!item || item.archived) error(404);
  return {
    item,
    machines: loadMachineSizes(db, locals.user.id),
    // A custom feature can be deleted only while no shot has used it.
    usedFeatures: item.kind === 'machine' ? usedFeatureKeys(db, locals.user.id) : []
  };
};

export const actions: Actions = {
  save: async ({ locals, request, params }) => {
    if (!locals.user) error(401);
    const ownerId = locals.user.id;
    let kind: Parameters<typeof sectionOf>[0] = 'machine';
    const problem = await saveGearForm(request, (input) => {
      saveGear(getDb(), ownerId, params.id, input, Date.now());
      kind = input.kind;
    });
    if (problem) return problem;
    redirect(303, `/library/gear/${sectionSlug(sectionOf(kind))}`);
  },
  // Archive; an item My setup uses is refused.
  archive: ({ locals, params }) => {
    if (!locals.user) error(401);
    const db = getDb();
    const item = loadGear(db, locals.user.id, params.id);
    const result = archiveGear(db, locals.user.id, params.id, Date.now());
    if (result === null || !item) error(404);
    if (result === 'in_my_setup')
      return fail(409, { problems: ['Used in My setup · choose another default first'] });
    redirect(303, `/library/gear/${sectionSlug(sectionOf(item.kind))}`);
  }
};
