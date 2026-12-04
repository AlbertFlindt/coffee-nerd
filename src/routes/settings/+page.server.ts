import { error, fail } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/connection.ts';
import { loadSettings, saveStep } from '#lib/server/db/settings.ts';
import {
  importEverything,
  ImportError,
  isJournalEmpty,
  mergeEverything
} from '#lib/server/db/import.ts';
import { readImport } from '#lib/domain/import.ts';
import type { StepName } from '#lib/domain/settings.ts';
import type { Actions, PageServerLoad } from './$types';

// Settings behind the gear on Home: the steps, your data (import moves a journal into an empty one, or
// adds to this one what it doesn't have yet), Sign out and the version.
export const load: PageServerLoad = ({ locals }) => {
  if (!locals.user) error(401);
  // Signing out clears this account's waiting shots, and asks first.
  const db = getDb();
  return {
    userId: locals.user.id,
    steps: loadSettings(db, locals.user.id).steps,
    journalEmpty: isJournalEmpty(db, locals.user.id)
  };
};

const NAMES: readonly StepName[] = ['dose', 'yield', 'time'];

export const actions: Actions = {
  // A tapped step is saved at once.
  steps: async ({ locals, request }) => {
    if (!locals.user) error(401);
    const data = await request.formData();
    const name = String(data.get('name') ?? '') as StepName;
    const step = Number(data.get('step'));
    if (!NAMES.includes(name) || !saveStep(getDb(), locals.user.id, name, step, Date.now()))
      return fail(400);
    return { saved: name };
  },

  // "Import everything": an export from another server. Into a new, empty journal it moves everything
  // (My setup and Brew next too); into one with entries it adds what isn't here yet (docs/SPEC.md §4.8).
  import: async ({ locals, request }) => {
    if (!locals.user) error(401);
    const file = (await request.formData()).get('file');
    if (!(file instanceof File) || file.size === 0)
      return fail(400, { problem: 'Choose the file "Export everything" saved.' });
    const read = readImport(await file.text());
    if (!read.ok) return fail(400, { problem: read.problem });
    try {
      const db = getDb();
      const imported = isJournalEmpty(db, locals.user.id)
        ? importEverything(db, locals.user.id, read.data, Date.now())
        : mergeEverything(db, locals.user.id, read.data);
      return { imported };
    } catch (problem) {
      if (problem instanceof ImportError) return fail(409, { problem: problem.message });
      // Ids already on this server, or anything else the database refused: nothing went in.
      console.error('Import failed', problem);
      return fail(400, { problem: 'This file could not be imported. Nothing was changed.' });
    }
  }
};
