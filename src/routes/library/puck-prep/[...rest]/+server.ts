import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// Puck prep became Brew prep: an old link or bookmark lands on the same page there.
export const GET: RequestHandler = ({ params, url }) => {
  redirect(308, `/library/brew-prep${params.rest ? `/${params.rest}` : ''}${url.search}`);
};
