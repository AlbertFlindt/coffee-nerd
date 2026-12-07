import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

// My setup moved under each brew method's Gear section; the old address is espresso's.
export const GET: RequestHandler = ({ url }) => {
  redirect(308, `/library/gear/espresso/setup${url.search}`);
};
