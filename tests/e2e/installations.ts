// The test installations: one server and one database each. Used by playwright.config.ts to start them
// and by the test files to open their database.
//
// The seeded files that build on each other's shots (the shot form saves them, the Journal, Home and the
// Library read them) are a chain: one shared database, one file after another. Every other seeded file
// has its own copy of the reference seed and its own server, so it runs alone, in parallel with the
// others, and fails alone.
import { basename } from 'node:path';

/** In the order they run; each needs the one before it. */
export const CHAIN = [
  'shot-form.test.ts',
  'shot-gear.test.ts',
  'shot-journal.test.ts',
  'tab-home.test.ts',
  'tab-library.test.ts',
  'tab-library-feature.test.ts',
  'tab-brew-prep.test.ts'
];

/** Seeded files with an installation of their own. */
export const ALONE = [
  'tab-accounts.test.ts',
  'tab-admin-settings.test.ts',
  'tab-administration.test.ts',
  'tab-api.test.ts',
  'tab-app.test.ts',
  'tab-cold-brew.test.ts',
  'tab-draft.test.ts',
  'tab-installed-height.test.ts',
  'tab-library-plus.test.ts',
  'tab-library-setup.test.ts',
  'tab-offline.test.ts',
  'tab-passwords.test.ts',
  'tab-per-method.test.ts',
  'tab-plain-http.test.ts',
  'tab-pour-over.test.ts',
  'tab-queue.test.ts',
  'tab-settings.test.ts',
  'tab-several-at-once.test.ts',
  'tab-single-sign-on.test.ts',
  'tab-tags.test.ts',
  'tab-update.test.ts',
  'tab-motion.test.ts',
  // Runs in Safari's engine (the "safari" project), not Chrome's.
  'safari-shot.test.ts'
];

const CHAIN_DATABASE = 'test-results/e2e-seeded.db';
const CHAIN_PORT = 4174;
// From 4200: no port up to 4299 is on the browsers' list of blocked ports, which WebKit doesn't
// refuse but never loads (4190 is on it). https://fetch.spec.whatwg.org/#port-blocking
const FIRST_ALONE_PORT = 4200;
const BLOCKED_PORTS = [
  4045, 4190, 5060, 5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6679, 6697
];

/** The other installations' files. */
export const UNSEEDED = [
  'foundation.test.ts',
  'insights.test.ts',
  'import.test.ts',
  'restore.test.ts'
];

const stem = (file: string) => file.replace(/\.test\.ts$/, '');

/** The database of a seeded test file: pass `import.meta.url` or the file name. */
export function seededDatabase(file: string): string {
  const name = basename(file);
  if (CHAIN.includes(name)) return CHAIN_DATABASE;
  if (ALONE.includes(name)) return `test-results/e2e-${stem(name)}.db`;
  throw new Error(`${name} is not a seeded test file: add it to tests/e2e/installations.ts`);
}

/** The port of a seeded test file's server. */
export function seededPort(file: string): number {
  const name = basename(file);
  if (CHAIN.includes(name)) return CHAIN_PORT;
  const i = ALONE.indexOf(name);
  if (i < 0)
    throw new Error(`${name} is not a seeded test file: add it to tests/e2e/installations.ts`);
  const port = FIRST_ALONE_PORT + i;
  if (BLOCKED_PORTS.includes(port))
    throw new Error(`Port ${port} is blocked in browsers: move the ports`);
  return port;
}

/** The test OpenID Connect provider (tests/e2e/oidc-provider.mjs). */
export const OIDC_PROVIDER_PORT = 4300;

export const projectName = (file: string) => `seeded:${stem(file)}`;
