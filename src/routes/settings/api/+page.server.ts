import { error } from '@sveltejs/kit';
import { apiTokenState, createApiToken, revokeApiToken } from '#lib/server/api/api.ts';
import { publicOrigin } from '#lib/server/auth/single-sign-on.ts';
import { getDb } from '#lib/server/db/connection.ts';
import { loadSettings } from '#lib/server/db/settings.ts';
import type { Actions, PageServerLoad } from './$types';

// Settings › API token (docs/SPEC.md §8): make, replace or revoke the account's one token for the
// read-only API. A new token is shown this once; the server keeps only its hash.
export const load: PageServerLoad = ({ locals, url, request }) => {
  if (!locals.user) error(401);
  const db = getDb();
  return {
    token: apiTokenState(db, locals.user.id),
    timeZone: loadSettings(db, locals.user.id).timeZone,
    now: Date.now(),
    // As the browser reaches the app, so it can be pasted into Home Assistant.
    address: `${publicOrigin(request, url)}/api/v1/summary`
  };
};

export const actions: Actions = {
  create: ({ locals }) => {
    if (!locals.user) error(401);
    return { token: createApiToken(getDb(), locals.user.id, Date.now()) };
  },
  revoke: ({ locals }) => {
    if (!locals.user) error(401);
    revokeApiToken(getDb(), locals.user.id);
    return { revoked: true };
  }
};
