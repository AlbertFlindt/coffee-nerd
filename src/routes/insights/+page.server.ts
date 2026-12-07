import { error } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/connection.ts';
import { BREW_METHODS, type BrewMethod } from '#lib/domain/method.ts';
import { loadInsights } from '#lib/server/insights/insights.ts';
import type { PageServerLoad } from './$types';

// Insights (screens 23–25): the data basis and every card of one brew method (?method=, else the
// method brewed last); the page shows one topic at a time.
export const load: PageServerLoad = ({ locals, url }) => {
  if (!locals.user) error(401);
  const asked = url.searchParams.get('method');
  const method = BREW_METHODS.find((m): m is BrewMethod => m === asked);
  return { insights: loadInsights(getDb(), locals.user.id, Date.now(), method) };
};
