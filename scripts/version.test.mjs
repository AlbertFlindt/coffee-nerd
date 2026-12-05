// Run by CI (ci.yml) and `node --test scripts/version.test.mjs`.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { appFiles, docsOnly, newer } from './version.mjs';

test('a version is newer by major, then minor, then patch, numerically', () => {
  assert.equal(newer('1.6.0', '1.5.0'), true);
  assert.equal(newer('1.10.0', '1.9.0'), true);
  assert.equal(newer('2.0.0', '1.99.99'), true);
  assert.equal(newer('1.5.1', '1.5.0'), true);
  assert.equal(newer('1.5.0', '1.5.0'), false);
  assert.equal(newer('1.4.9', '1.5.0'), false);
});

test('docs, CI, tests and their config, Claude Code files and the check scripts are not app changes', () => {
  const notApp = [
    '.github/workflows/ci.yml',
    '.claude/skills/release/SKILL.md',
    'docs/SPEC.md',
    'tests/e2e/home.test.ts',
    'playwright.config.ts',
    'README.md',
    'CHANGELOG.md',
    'LICENSE',
    'scripts/version.mjs',
    'scripts/version.test.mjs',
    'scripts/docs-check.mjs',
    'scripts/check.mjs',
    ''
  ];
  assert.deepEqual(appFiles(notApp), []);
});

test('source, config, the lockfile and other scripts are app changes', () => {
  const app = [
    'src/routes/+page.svelte',
    'package.json',
    'package-lock.json',
    'Dockerfile',
    'vite.config.ts',
    'scripts/reset-password.mjs',
    'src/lib/README.md'
  ];
  assert.deepEqual(appFiles(app), app);
});

test('only docs and Claude Code files skip the end-to-end tests; CI and tests do not', () => {
  assert.equal(docsOnly(['README.md', 'docs/SPEC.md', '.claude/rules/db.md', '']), true);
  assert.equal(docsOnly(['README.md', '.github/workflows/ci.yml']), false);
  assert.equal(docsOnly(['tests/e2e/home.test.ts']), false);
  assert.equal(docsOnly(['src/app.css']), false);
});
