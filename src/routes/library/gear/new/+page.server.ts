import { error, redirect } from '@sveltejs/kit';
import { sectionOf, sectionSlug } from '#lib/domain/gear-section.ts';
import { addGear, loadMachineSizes } from '#lib/server/db/gear.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { guideNext, guideOf, skipBasketStep } from '#lib/server/first-run.ts';
import { saveGearForm } from '#lib/server/gear-form.ts';
import type { Actions, PageServerLoad } from './$types';

const KINDS = ['machine', 'grinder', 'basket', 'brewer', 'dripper', 'filter'] as const;

// Add gear: ?kind=machine|grinder|basket|brewer|dripper|filter opens that kind's page, empty. With &guide=1 it is a step
// of the step-by-step start: "Step n of 5", "Next", and the basket step can be skipped.
export const load: PageServerLoad = ({ locals, url }) => {
  if (!locals.user) error(401);
  const kind = KINDS.find((k) => k === url.searchParams.get('kind'));
  if (!kind) error(404);
  return {
    kind,
    machines: loadMachineSizes(getDb(), locals.user.id),
    guide:
      url.searchParams.has('guide') &&
      (kind === 'machine' || kind === 'grinder' || kind === 'basket')
        ? guideOf(kind)
        : null
  };
};

export const actions: Actions = {
  save: async ({ locals, request, url }) => {
    if (!locals.user) error(401);
    const ownerId = locals.user.id;
    const db = getDb();
    let kind: Parameters<typeof sectionOf>[0] = 'machine';
    const problem = await saveGearForm(request, (input) => {
      addGear(db, ownerId, input, Date.now());
      kind = input.kind;
    });
    if (problem) return problem;
    // Back to the section that lists the new gear.
    redirect(
      303,
      url.searchParams.has('guide')
        ? guideNext(db, ownerId)
        : `/library/gear/${sectionSlug(sectionOf(kind))}`
    );
  },
  // The basket step can be skipped; the guide remembers it.
  skip: ({ locals }) => {
    if (!locals.user) error(401);
    const db = getDb();
    skipBasketStep(db, locals.user.id, Date.now());
    redirect(303, guideNext(db, locals.user.id));
  }
};
