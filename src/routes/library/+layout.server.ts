import { takeFlash } from '#lib/server/flash.ts';
import type { LayoutServerLoad } from './$types';

// After a shot saved from "+" on a Library page, the page shows the "Shot saved" bar.
export const load: LayoutServerLoad = ({ locals, cookies }) => ({
  flash: locals.offlineCopy ? null : takeFlash(cookies)
});
