import { json } from '@sveltejs/kit';
import { apiSummary, userByApiToken } from '#lib/server/api/api.ts';
import { getDb } from '#lib/server/db/connection.ts';
import type { RequestHandler } from './$types';

// The read-only API (docs/SPEC.md §8): the bean on Home and the last shot, for the account whose token
// is sent as "Authorization: Bearer cn_…". Never cached, never in a URL.
const NO_STORE = { 'cache-control': 'no-store' };

export const GET: RequestHandler = ({ request }) => {
  const now = Date.now();
  const [scheme, token] = (request.headers.get('authorization') ?? '').split(' ');
  const db = getDb();
  const account = scheme === 'Bearer' && token ? userByApiToken(db, token, now) : null;
  if (!account)
    return json(
      { error: 'Send your API token from Settings as "Authorization: Bearer <token>".' },
      { status: 401, headers: { ...NO_STORE, 'www-authenticate': 'Bearer' } }
    );
  return json(apiSummary(db, account.id, now), { headers: NO_STORE });
};
