#!/usr/bin/env node
// The health check: every step CI runs on a pull request, in CI's order, stopping at the first
// failure. Run it before every pull request, so a failure shows up here, not after a push.
//
//   node scripts/check.mjs             all steps, the end-to-end tests included
//   node scripts/check.mjs --skip-e2e  without the end-to-end tests (CI runs those in their own job)
//
// Not here: the Docker image job (needs Docker) and the version and changelog job (needs the base
// branch; the release skill covers it).
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const skipE2e = process.argv.includes('--skip-e2e');

const steps = [
  ['Types (svelte-check, tsc)', 'npm', ['run', 'check']],
  ['Lint (Prettier, ESLint, version)', 'npm', ['run', 'lint']],
  ['Docs budget', 'node', ['scripts/docs-check.mjs']],
  ['Unit and hook tests', 'npm', ['test']],
  ['Version script tests', 'node', ['--test', 'scripts/version.test.mjs']],
  ['Production build', 'npm', ['run', 'build']],
  ...(skipE2e ? [] : [['End-to-end tests', 'npm', ['run', 'test:e2e']]])
];

const started = Date.now();
for (const [name, command, args] of steps) {
  const t = Date.now();
  console.log(`\n==> ${name}`);
  const { status } = spawnSync(command, args, { cwd: ROOT, stdio: 'inherit' });
  if (status !== 0) {
    console.error(`\n==> FAILED: ${name} (${command} ${args.join(' ')})`);
    process.exit(status ?? 1);
  }
  console.log(`==> ${name}: ok in ${Math.round((Date.now() - t) / 1000)} s`);
}
console.log(`\n==> OK in ${Math.round((Date.now() - started) / 1000)} s`);
