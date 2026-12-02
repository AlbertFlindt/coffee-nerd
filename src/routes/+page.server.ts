import { error, fail, redirect } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/connection.ts';
import { chooseHomeBean, chooseHomeGraph, loadHome } from '#lib/server/db/home.ts';
import { bean } from '#lib/server/db/schema.ts';
import { rateShot, reopenAutoFinishedBean, ShotRejected } from '#lib/server/db/shots.ts';
import { scoreField } from '#lib/domain/taste.ts';
import { setFlash, takeFlash } from '#lib/server/flash.ts';
import { originPath } from '#lib/server/journal-filters.ts';
import { originOf } from '#lib/domain/origin.ts';
import { and, eq } from 'drizzle-orm';
import type { Actions, PageServerLoad } from './$types';

// Home (screen 6): the bean you're brewing, its last shot, quick numbers and best recipe.
export const load: PageServerLoad = ({ locals, cookies }) => {
  if (!locals.user) error(401);
  return {
    // Whose shots wait on the phone; they are only shown and sent for their own account.
    userId: locals.user.id,
    home: loadHome(getDb(), locals.user.id, Date.now()),
    flash: locals.offlineCopy ? null : takeFlash(cookies)
  };
};

export const actions: Actions = {
  // The bean pill chooses the bean Home shows and "+" starts from.
  bean: async ({ locals, request }) => {
    if (!locals.user) error(401);
    const beanId = String((await request.formData()).get('beanId') ?? '');
    if (!chooseHomeBean(getDb(), locals.user.id, beanId, Date.now())) return fail(404);
    return { chosen: true };
  },

  // A graph chip: Home opens on the graph chosen last.
  graph: async ({ locals, request }) => {
    if (!locals.user) error(401);
    const graph = String((await request.formData()).get('graph') ?? '');
    if (!chooseHomeGraph(getDb(), locals.user.id, graph, Date.now())) return fail(400);
    return { graph };
  },

  // The Rate block on the Last shot card sets the shot's score.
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
  },

  // Undo after a shot finished the bean automatically.
  undoFinish: async ({ locals, request, cookies }) => {
    if (!locals.user) error(401);
    const data = await request.formData();
    const beanId = String(data.get('beanId') ?? '');
    const db = getDb();
    if (reopenAutoFinishedBean(db, locals.user.id, beanId, Date.now())) {
      const reopened = db
        .select({ name: bean.name })
        .from(bean)
        .where(and(eq(bean.id, beanId), eq(bean.ownerId, locals.user.id)))
        .get();
      setFlash(cookies, request, { kind: 'reopened', beanName: reopened?.name ?? '' });
    }
    // The bar stays on the page that showed it, Home or the Journal.
    redirect(303, originPath(originOf(String(data.get('from') ?? '')), cookies));
  }
};
