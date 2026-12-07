import { error, fail, redirect } from '@sveltejs/kit';
import { sectionOfSlug } from '#lib/domain/gear-section.ts';
import type { BrewMethod } from '#lib/domain/method.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { loadMySetupForm, MySetupRejected, saveMySetup } from '#lib/server/db/my-setup.ts';
import { guideNext, guideOf } from '#lib/server/first-run.ts';
import type { Actions, PageServerLoad } from './$types';

/** The brew method a section's My setup is for; grinders have none. */
function methodOf(slug: string): BrewMethod {
  const section = sectionOfSlug(slug);
  if (!section || section === 'grinders') error(404);
  return section;
}

// Edit My setup (screen 13) for one brew method: where its new beans start, chosen here only. With
// ?guide=1, espresso's is step 4 of the step-by-step start.
export const load: PageServerLoad = ({ locals, url, params }) => {
  if (!locals.user) error(401);
  const method = methodOf(params.section);
  return {
    setup: loadMySetupForm(getDb(), locals.user.id, method),
    guide: url.searchParams.has('guide') && method === 'espresso' ? guideOf('setup') : null
  };
};

export const actions: Actions = {
  save: async ({ locals, request, url, params }) => {
    if (!locals.user) error(401);
    const method = methodOf(params.section);
    const raw = String((await request.formData()).get('payload') ?? '');
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return fail(400, { problems: ['Something on this page is not right'] });
    }
    try {
      saveMySetup(getDb(), locals.user.id, input, Date.now(), method);
    } catch (err) {
      if (!(err instanceof MySetupRejected)) throw err;
      return fail(400, { problems: err.problems });
    }
    redirect(
      303,
      url.searchParams.has('guide')
        ? guideNext(getDb(), locals.user.id)
        : `/library/gear/${params.section}`
    );
  }
};
