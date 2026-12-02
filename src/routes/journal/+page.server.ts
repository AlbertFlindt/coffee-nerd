import { error, fail } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/connection.ts';
import { loadJournal } from '#lib/server/db/journal.ts';
import { rateShot, ShotRejected } from '#lib/server/db/shots.ts';
import { scoreField } from '#lib/domain/taste.ts';
import { takeFlash } from '#lib/server/flash.ts';
import { rememberJournalFilters } from '#lib/server/journal-filters.ts';
import type { Actions, PageServerLoad } from './$types';

// Journal (screen 22): every shot, newest first; ?bean=, ?recipe= and ?unrated=1 filter it. After a
// shot saved from the Journal's "+", it shows the "Shot saved" bar.
export const load: PageServerLoad = ({ locals, url, cookies, request }) => {
  if (!locals.user) error(401);
  const now = Date.now();
  const journal = loadJournal(
    getDb(),
    locals.user.id,
    {
      beanId: url.searchParams.get('bean') ?? undefined,
      recipeId: url.searchParams.get('recipe') ?? undefined,
      unrated: url.searchParams.get('unrated') === '1'
    },
    now
  );
  // Remember the filters in effect; ids that no longer exist are dropped.
  if (!locals.offlineCopy) rememberJournalFilters(cookies, journal, request);
  // Whose shots wait on the phone; they are only shown and sent for their own account.
  return {
    userId: locals.user.id,
    now,
    journal,
    flash: locals.offlineCopy ? null : takeFlash(cookies)
  };
};

export const actions: Actions = {
  // The Rate sheet sets the score of one shot.
  rate: async ({ locals, request }) => {
    if (!locals.user) error(401);
    const data = await request.formData();
    try {
      if (
        !rateShot(
          getDb(),
          locals.user.id,
          String(data.get('shotId') ?? ''),
          scoreField(data.get('score')),
          Date.now()
        )
      )
        return fail(404);
    } catch (e) {
      if (e instanceof ShotRejected) return fail(400);
      throw e;
    }
    return { rated: true };
  }
};
