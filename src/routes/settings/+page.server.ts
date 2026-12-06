import { error, fail, redirect, type RequestEvent } from '@sveltejs/kit';
import { startOidc } from '#lib/server/auth/oidc.ts';
import {
  linkedSignIns,
  proxyUserOf,
  publicOrigin,
  setOidcLink,
  setProxyLink,
  userByProxyUser
} from '#lib/server/auth/single-sign-on.ts';
import { mayUnlink, passwordSignInOn } from '#lib/server/auth/server-settings.ts';
import { ssoConfig } from '#lib/server/auth/sso-config.ts';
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
// adds to this one what it doesn't have yet), single sign-on when the server has it, Administration for
// the administrator, Sign out and the version.
export const load: PageServerLoad = (event) => {
  const { locals, url } = event;
  if (!locals.user) error(401);
  // Signing out clears this account's waiting shots, and asks first.
  const db = getDb();
  return {
    userId: locals.user.id,
    steps: loadSettings(db, locals.user.id).steps,
    journalEmpty: isJournalEmpty(db, locals.user.id),
    signIn: signInMethods(event, locals.user.id),
    // Change password only while passwords sign in (Administration › Sign-in).
    passwords: passwordSignInOn(db, ssoConfig()),
    signInProblem: signInProblem(url.searchParams.get('problem')),
    // Only the administrator sees the way to Administration; the page itself checks again.
    administrator: locals.user.isAdmin
  };
};

const SIGN_IN_PROBLEMS = new Map([
  ['link-failed', 'Linking did not finish. Nothing was changed.'],
  ['link-taken', 'That account is already linked to another journal.'],
  ['proxy-missing', 'Your proxy did not name you on this visit. Nothing was changed.'],
  ['unreachable', 'The sign-in service could not be reached. Try again later.'],
  [
    'last-way-in',
    'Password sign-in is off, so this is your only way to sign in. Nothing was changed.'
  ]
]);

const signInProblem = (key: string | null) => (key && SIGN_IN_PROBLEMS.get(key)) || null;

/** The single sign-on methods this server has, and what this account linked; null when it has none. */
function signInMethods({ request, getClientAddress }: RequestEvent, userId: string) {
  const { oidc, proxy } = ssoConfig();
  if (!oidc && !proxy) return null;
  const linked = linkedSignIns(getDb(), userId);
  return {
    oidc: oidc ? { name: oidc.name, linked: linked.oidc } : null,
    proxy: proxy
      ? { linked: linked.proxyUser, seen: proxyUserOf(proxy, request.headers, getClientAddress()) }
      : null
  };
}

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

  // Linking single sign-on goes through the provider and back to the callback, which links it.
  linkOidc: async ({ locals, cookies, request, url }) => {
    if (!locals.user) error(401);
    const { oidc } = ssoConfig();
    if (!oidc) error(404);
    let to: URL;
    try {
      to = await startOidc(oidc, cookies, request, publicOrigin(request, url), 'link');
    } catch (problem) {
      console.error('Single sign-on could not reach the provider', problem);
      redirect(303, '/settings?problem=unreachable');
    }
    redirect(303, to.href, { external: [to.origin] });
  },

  // Each link and unlink opens Settings afresh, which also clears an earlier problem line.
  // Never the last way in: while password sign-in is off, an account keeps one way to sign in.
  unlinkOidc: ({ locals }) => {
    if (!locals.user) error(401);
    if (!mayUnlink(getDb(), ssoConfig(), locals.user.id, 'oidc'))
      redirect(303, '/settings?problem=last-way-in');
    setOidcLink(getDb(), locals.user.id, null, Date.now());
    redirect(303, '/settings');
  },

  // The name is the one the trusted proxy sends with this very request, never one from the form.
  linkProxy: ({ locals, request, getClientAddress }) => {
    if (!locals.user) error(401);
    const name = proxyUserOf(ssoConfig().proxy, request.headers, getClientAddress());
    if (!name) redirect(303, '/settings?problem=proxy-missing');
    const db = getDb();
    const holder = userByProxyUser(db, name);
    if (holder && holder.id !== locals.user.id) redirect(303, '/settings?problem=link-taken');
    setProxyLink(db, locals.user.id, name, Date.now());
    redirect(303, '/settings');
  },

  unlinkProxy: ({ locals }) => {
    if (!locals.user) error(401);
    if (!mayUnlink(getDb(), ssoConfig(), locals.user.id, 'proxy'))
      redirect(303, '/settings?problem=last-way-in');
    setProxyLink(getDb(), locals.user.id, null, Date.now());
    redirect(303, '/settings');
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
