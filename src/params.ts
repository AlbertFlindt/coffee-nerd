// Route parameter matchers (SvelteKit: a Standard Schema per matcher).
import { z } from 'zod';

export const params = {
  /** A section of the Gear page: a brew method, or the grinders every method shares. */
  section: z.enum(['espresso', 'pour-over', 'cold-brew', 'grinders'])
};
