import { readdirSync } from 'node:fs';
import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import {
  ALONE,
  CHAIN,
  OIDC_PROVIDER_PORT,
  projectName,
  seededDatabase,
  seededPort,
  UNSEEDED
} from './tests/e2e/installations';
import { latestWednesdayMorning } from './tests/e2e/clock';

// End-to-end tests run at the reference viewport, Pixel 8a 412 × 915 (CLAUDE.md).
// Installations, each its own server and database (tests/e2e/installations.ts):
// - "first-run" starts empty to test creating the account;
// - the seeded projects start from the reference seed (npm run db:seed) for the screens, which use seeded
//   data only: the files that build on each other's shots run as a chain on one database, each other file
//   on its own copy, so it can run alone (`npx playwright test --project=seeded:tab-queue`);
// - "insights" adds the seeded shot history (npm run db:seed -- --history) for Insights;
// - "seeded:tab-single-sign-on" and "seeded:tab-admin-settings" also sign in with the test OpenID Connect provider
//   (tests/e2e/oidc-provider.mjs) and trusts a sign-in proxy header from this machine;
// - "import" starts empty and moves the shot history from "insights" into it with "Export everything" and
//   "Import everything".
// Files run in parallel; the tests in a file run in order.
// Every server, seed and page runs on the tests' clock (tests/e2e/clock.ts): set once here, inherited
// by the servers and the test workers.
const realNow = Date.now();
process.env.E2E_CLOCK_OFFSET ??= String(latestWednesdayMorning(realNow) - realNow);
const clock = {
  E2E_CLOCK_OFFSET: process.env.E2E_CLOCK_OFFSET,
  NODE_OPTIONS: '--import ./tests/e2e/fixed-clock.mjs'
};

// A test file in no installation would never run.
const unplaced = readdirSync('tests/e2e')
  .filter((f) => f.endsWith('.test.ts'))
  .filter((f) => ![...CHAIN, ...ALONE, ...UNSEEDED].includes(f));
if (unplaced.length)
  throw new Error(`Add ${unplaced.join(', ')} to an installation in tests/e2e/installations.ts`);

const SAFARI = 'safari-shot.test.ts';
const seeded = {
  ...devices['Pixel 7'],
  viewport: { width: 412, height: 915 },
  deviceScaleFactor: 2
};
// Single sign-on for its own file only: the other installations sign in with the password alone.
const WITH_SSO = {
  // Authentik's issuer ends in a slash; set without it, as an address is easily copied.
  OIDC_ISSUER: `http://localhost:${OIDC_PROVIDER_PORT}/application/o/coffee-nerd`,
  OIDC_CLIENT_ID: 'coffee-nerd',
  OIDC_CLIENT_SECRET: 'test-only~secret.with-rfc3986_characters',
  OIDC_NAME: 'Test ID',
  TRUSTED_HEADER: 'Remote-User',
  TRUSTED_PROXY: '127.0.0.1, ::1'
};
const SINGLE_SIGN_ON: Record<string, Record<string, string>> = {
  'tab-single-sign-on.test.ts': WITH_SSO,
  'tab-admin-settings.test.ts': WITH_SSO
};
const seededServer = (file: string) => {
  const database = seededDatabase(file);
  const port = seededPort(file);
  return {
    command: `rm -f ${database}* && npm run db:seed && node build`,
    port,
    reuseExistingServer: !process.env.CI,
    env: { ...clock, DATABASE_PATH: database, PORT: String(port), ...SINGLE_SIGN_ON[file] }
  };
};

const projects: PlaywrightTestConfig['projects'] = [
  {
    name: 'first-run',
    testMatch: 'foundation.test.ts',
    use: { baseURL: 'http://localhost:4173' }
  },
  // 2× pixel density, as on the reference phone; the tests save screenshots at it.
  ...CHAIN.map((file, i) => ({
    name: projectName(file),
    testMatch: file,
    dependencies: i === 0 ? [] : [projectName(CHAIN[i - 1])],
    use: { ...seeded, baseURL: `http://localhost:${seededPort(file)}` }
  })),
  ...ALONE.filter((file) => file !== SAFARI).map((file) => ({
    name: projectName(file),
    testMatch: file,
    use: { ...seeded, baseURL: `http://localhost:${seededPort(file)}` }
  })),
  // Safari's engine, as on iPhone and iPad, at the reference size.
  {
    name: 'safari',
    testMatch: SAFARI,
    use: {
      ...devices['iPhone 15'],
      viewport: { width: 412, height: 915 },
      baseURL: `http://localhost:${seededPort(SAFARI)}`
    }
  },
  {
    name: 'insights',
    testMatch: 'insights.test.ts',
    use: { ...seeded, baseURL: 'http://localhost:4175' }
  },
  {
    name: 'import',
    testMatch: 'import.test.ts',
    use: { baseURL: 'http://localhost:4176' }
  },
  {
    name: 'restore',
    testMatch: 'restore.test.ts',
    use: { ...seeded, baseURL: 'http://localhost:4177' }
  }
];

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  // One file per worker at a time; its tests share the file's page and run in order.
  workers: process.env.CI ? 2 : 4,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    ...devices['Pixel 7'],
    viewport: { width: 412, height: 915 },
    // A test that fails only now and then in CI leaves its trace in the playwright-report artifact
    // (open it with `npx playwright show-trace`), so the cause can be found instead of guessed.
    trace: process.env.CI ? 'retain-on-failure' : 'off'
  },
  projects,
  // The real production server (adapter-node), not vite preview: it is what the Docker image runs.
  // Servers start in order, so the first one builds the app for all of them.
  webServer: [
    {
      command: 'rm -f test-results/e2e.db* && npm run build && node build',
      port: 4173,
      reuseExistingServer: !process.env.CI,
      env: { ...clock, DATABASE_PATH: 'test-results/e2e.db', PORT: '4173' }
    },
    {
      command: 'node tests/e2e/oidc-provider.mjs',
      port: OIDC_PROVIDER_PORT,
      reuseExistingServer: !process.env.CI,
      env: { ...clock, PORT: String(OIDC_PROVIDER_PORT) }
    },
    seededServer(CHAIN[0]),
    ...ALONE.map(seededServer),
    {
      command: 'rm -f test-results/e2e-insights.db* && npm run db:seed -- --history && node build',
      port: 4175,
      reuseExistingServer: !process.env.CI,
      env: { ...clock, DATABASE_PATH: 'test-results/e2e-insights.db', PORT: '4175' }
    },
    {
      command: 'rm -f test-results/e2e-import.db* && node build',
      port: 4176,
      reuseExistingServer: !process.env.CI,
      // As the Docker image sets it, so a large journal's export fits.
      env: {
        ...clock,
        DATABASE_PATH: 'test-results/e2e-import.db',
        PORT: '4176',
        BODY_SIZE_LIMIT: '16M'
      }
    },
    {
      // Empty, in a folder of its own (as /data), where a restore keeps the earlier database.
      command: 'rm -rf test-results/e2e-restore && node build',
      port: 4177,
      reuseExistingServer: !process.env.CI,
      env: {
        ...clock,
        DATABASE_PATH: 'test-results/e2e-restore/coffee-nerd.db',
        PORT: '4177',
        BODY_SIZE_LIMIT: '16M'
      }
    }
  ]
});
