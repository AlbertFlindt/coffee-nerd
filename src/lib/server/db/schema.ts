// Drizzle schema: exactly docs/SPEC.md §3. A change here is a change to that document too.
// Quantities are whole thousandths (docs/SPEC.md §1.4), times are UTC milliseconds, ids are UUID v7 text.
// JSON columns are checked with the Zod schemas in src/lib/domain/schemas.ts before they are written.
import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  primaryKey,
  sqliteTable,
  sqliteView,
  text,
  uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { BREW_METHODS, type BrewMethod } from '../../domain/method';
import type {
  BasketSpec,
  BrewerSpec,
  DripperSpec,
  FilterSpec,
  FeatureValue,
  GrinderSpec,
  MachineSpec,
  PrepStepSetting,
  RoutineSteps,
  SetupSnapshot
} from '../../domain/schemas';

const id = () => text('id').primaryKey();
const timestamps = {
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull()
};
const owner = () =>
  text('owner_id')
    .notNull()
    .references(() => user.id);
/** Library items: owned, shareable later, archived instead of deleted (docs/SPEC.md §1.7). */
const libraryItem = () => ({
  ownerId: owner(),
  shared: integer('shared', { mode: 'boolean' }).notNull().default(false),
  archivedAt: integer('archived_at')
});

export const user = sqliteTable('user', {
  id: id(),
  name: text('name').notNull(),
  /** The name ignoring case (auth/account-name.js): unique, so two accounts never share a name (docs/SPEC.md §3). */
  nameKey: text('name_key').notNull().unique(),
  email: text('email'), // optional, unused for now
  passwordHash: text('password_hash').notNull(),
  /** The linked OpenID Connect identity: the issuer and its subject, `<issuer> <sub>` (docs/SPEC.md §3). */
  oidcSubject: text('oidc_subject').unique(),
  /** The linked name a trusted sign-in proxy sends in its header (docs/SPEC.md §3). */
  proxyUser: text('proxy_user').unique(),
  /** The administrator: sees Administration in Settings (docs/SPEC.md §3). The first account is one. */
  isAdmin: integer('is_admin', { mode: 'boolean' }).notNull().default(false),
  /** Signed in with a one-time password: every page leads to "Choose a new password" until one is set (docs/SPEC.md §3). */
  mustChangePassword: integer('must_change_password', { mode: 'boolean' }).notNull().default(false),
  ...timestamps
});

/**
 * Settings for the whole server that the administrator changes in Administration (docs/SPEC.md §3,
 * `server_settings`): one row, id 1, with a typed column per setting, made by the migration. One row
 * rather than key/value pairs, so each setting has its type, default and NOT NULL in the database and
 * reads as a plain column.
 */
export const serverSettings = sqliteTable(
  'server_settings',
  {
    id: integer('id').primaryKey(),
    /** Password sign-in; turned off only while single sign-on can sign the administrator in. */
    passwordSignIn: integer('password_sign_in', { mode: 'boolean' }).notNull().default(true),
    /** Single sign-on makes an account for an identity no account linked. */
    ssoMakesAccounts: integer('sso_makes_accounts', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at').notNull()
  },
  (t) => [check('server_settings_one_row', sql`${t.id} = 1`)]
);

/** Sign-in sessions. `id` is the SHA-256 of the cookie token; the token itself is never stored. */
/**
 * An account's token for the read-only API (docs/SPEC.md §8): at most one. Only the SHA-256 of the token
 * is kept, as for sessions; the token itself is shown once, when it is made.
 */
export const apiToken = sqliteTable('api_token', {
  tokenHash: text('token_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .unique()
    .references(() => user.id, { onDelete: 'cascade' }),
  createdAt: integer('created_at').notNull(),
  /** The last request it answered; null until it is used. */
  lastUsedAt: integer('last_used_at')
});

export const session = sqliteTable(
  'session',
  {
    id: id(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    expiresAt: integer('expires_at').notNull(),
    ...timestamps
  },
  (t) => [index('session_user').on(t.userId)]
);

/** My setup: starting values for a bean's first shot. Empty until set up. */
export const userSettings = sqliteTable('user_settings', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id),
  defaultMachineId: text('default_machine_id').references(() => gear.id),
  defaultGrinderId: text('default_grinder_id').references(() => gear.id),
  defaultBasketId: text('default_basket_id').references(() => gear.id),
  defaultRoutineId: text('default_routine_id').references(() => routine.id),
  defaultGrind: integer('default_grind'),
  defaultDose: integer('default_dose'),
  defaultYield: integer('default_yield'),
  defaultFeatures: text('default_features', { mode: 'json' })
    .$type<Record<string, FeatureValue>>()
    .notNull()
    .default(sql`'{}'`),
  timeZone: text('time_zone').notNull(),
  /** −/+ steps on the shot form and Edit My setup, per user: 0.1 g, 0.1 g and 1 s by default. */
  doseStep: integer('dose_step').notNull().default(100),
  yieldStep: integer('yield_step').notNull().default(100),
  timeStep: integer('time_step').notNull().default(1000),
  ...timestamps
});

/**
 * My setup for a brew method other than espresso (espresso's is in `user_settings`): where a bean's
 * first brew of that method starts. `holder_id` is a pour over's filter.
 */
export const methodSetup = sqliteTable(
  'method_setup',
  {
    userId: text('user_id')
      .notNull()
      .references(() => user.id),
    method: text('method', { enum: BREW_METHODS }).notNull(),
    brewerId: text('brewer_id')
      .notNull()
      .references(() => gear.id),
    grinderId: text('grinder_id')
      .notNull()
      .references(() => gear.id),
    holderId: text('holder_id').references(() => gear.id),
    routineId: text('routine_id').references(() => routine.id),
    grind: integer('grind').notNull(),
    dose: integer('dose').notNull(),
    features: text('features', { mode: 'json' }).$type<Record<string, FeatureValue>>().notNull(),
    ...timestamps
  },
  (t) => [primaryKey({ columns: [t.userId, t.method] })]
);

/** Fast-changing state: Home's bean, Brew next (one column, so only one mark), last graph. */
export const appState = sqliteTable('app_state', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id),
  currentBeanId: text('current_bean_id').references(() => bean.id),
  brewNextRecipeId: text('brew_next_recipe_id').references(() => recipe.id),
  homeGraph: text('home_graph'),
  /** The step-by-step start's basket step was skipped, so it is not asked again. */
  basketStepSkipped: integer('basket_step_skipped', { mode: 'boolean' }).notNull().default(false),
  /**
   * A routine just chosen for new shots: the next shot starts with it; saving a shot clears it.
   * No foreign key, so deleting the routine never fails on it; prefill ignores one that is gone.
   */
  nextRoutineId: text('next_routine_id'),
  ...timestamps
});

export const bean = sqliteTable(
  'bean',
  {
    id: id(),
    ownerId: owner(),
    shared: integer('shared', { mode: 'boolean' }).notNull().default(false),
    rebuyOfId: text('rebuy_of_id').references((): ReturnType<typeof text> => bean.id),
    name: text('name').notNull(),
    roaster: text('roaster'),
    region: text('region'),
    variety: text('variety'),
    countryCode: text('country_code'),
    process: text('process', { enum: ['washed', 'natural', 'honey', 'anaerobic', 'other'] }),
    altitudeMinM: integer('altitude_min_m'),
    altitudeMaxM: integer('altitude_max_m'),
    roastLevel: text('roast_level', { enum: ['light', 'medium_light', 'medium', 'dark'] }),
    roastDate: text('roast_date').notNull(), // calendar date, YYYY-MM-DD
    bagWeight: integer('bag_weight'),
    status: text('status', { enum: ['open', 'finished'] })
      .notNull()
      .default('open'),
    finishedAt: integer('finished_at'),
    finishedAutomatically: integer('finished_automatically', { mode: 'boolean' })
      .notNull()
      .default(false),
    ...timestamps
  },
  (t) => [index('bean_owner').on(t.ownerId)]
);

/** Machines, grinders, baskets, cold brew brewers, drippers and filters in one table, each with a spec for its kind. */
export const gear = sqliteTable(
  'gear',
  {
    id: id(),
    ...libraryItem(),
    kind: text('kind', {
      enum: ['machine', 'grinder', 'basket', 'brewer', 'dripper', 'filter']
    }).notNull(),
    name: text('name').notNull(),
    spec: text('spec', { mode: 'json' })
      .$type<MachineSpec | GrinderSpec | BasketSpec | BrewerSpec | DripperSpec | FilterSpec>()
      .notNull(),
    ...timestamps
  },
  (t) => [index('gear_owner').on(t.ownerId)]
);

export const prepStep = sqliteTable(
  'prep_step',
  {
    id: id(),
    ...libraryItem(),
    name: text('name').notNull(),
    setting: text('setting', { mode: 'json' }).$type<PrepStepSetting>().notNull(),
    ...timestamps
  },
  (t) => [index('prep_step_owner').on(t.ownerId)]
);

/** A straight line of steps with their values. */
export const routine = sqliteTable(
  'routine',
  {
    id: id(),
    ...libraryItem(),
    name: text('name').notNull(),
    steps: text('steps', { mode: 'json' }).$type<RoutineSteps>().notNull(),
    /** The brew methods it is offered for; routines from before brew prep are espresso's puck prep. */
    methods: text('methods', { mode: 'json' })
      .$type<BrewMethod[]>()
      .notNull()
      .default(sql`'["espresso"]'`),
    ...timestamps
  },
  (t) => [index('routine_owner').on(t.ownerId)]
);

/** What you set. Never edited; the database allows one recipe per identical setup. */
export const recipe = sqliteTable(
  'recipe',
  {
    id: id(),
    ownerId: owner(),
    method: text('method', { enum: BREW_METHODS }).notNull().default('espresso'),
    beanId: text('bean_id')
      .notNull()
      .references(() => bean.id),
    machineId: text('machine_id')
      .notNull()
      .references(() => gear.id),
    grinderId: text('grinder_id')
      .notNull()
      .references(() => gear.id),
    basketId: text('basket_id').references(() => gear.id),
    routineId: text('routine_id').references(() => routine.id),
    grind: integer('grind').notNull(),
    /** The recipe's dose; a shot within 0.2 g of it is this recipe. */
    dose: integer('dose').notNull(),
    setup: text('setup', { mode: 'json' }).$type<SetupSnapshot>().notNull(),
    fingerprint: text('fingerprint').notNull(),
    ...timestamps
  },
  (t) => [
    uniqueIndex('recipe_identity_dose').on(t.ownerId, t.beanId, t.machineId, t.fingerprint, t.dose)
  ]
);

/** What you got. Taste is null when not rated or not set, never 0. */
export const shot = sqliteTable(
  'shot',
  {
    id: id(), // may be made on the phone (offline queue)
    ownerId: owner(),
    recipeId: text('recipe_id')
      .notNull()
      .references(() => recipe.id),
    brewedAt: integer('brewed_at').notNull(),
    /** The exact dose brewed, for ratio and grams used; its recipe's dose is within 0.2 g. */
    dose: integer('dose').notNull().default(0),
    yield: integer('yield'), // empty = not set; a shot may be saved without it
    time: integer('time'), // empty = not set; a shot may be saved without it
    score: integer('score'),
    balance: integer('balance'),
    body: integer('body'),
    sweetness: integer('sweetness'),
    aftertaste: integer('aftertaste'),
    notes: text('notes'),
    ...timestamps
  },
  (t) => [index('shot_owner_brewed').on(t.ownerId, t.brewedAt), index('shot_recipe').on(t.recipeId)]
);

/** Flavor notes in fixed families. Names are unique per account, ignoring case. */
export const tag = sqliteTable(
  'tag',
  {
    id: id(),
    ownerId: owner(),
    shared: integer('shared', { mode: 'boolean' }).notNull().default(false),
    name: text('name').notNull(),
    family: text('family', {
      enum: ['fruity', 'sweet', 'floral', 'nutty_roasty', 'other']
    }).notNull(),
    builtIn: integer('built_in', { mode: 'boolean' }).notNull().default(false),
    /** Removed while shots used it: off the Tasting chips and the Tags page, kept on its shots. */
    archivedAt: integer('archived_at'),
    ...timestamps
  },
  (t) => [uniqueIndex('tag_owner_name').on(t.ownerId, sql`lower(${t.name})`)]
);

/** Two notes the duplicate finder no longer suggests merging, after "Keep both"; lower id first. */
export const tagPairKept = sqliteTable(
  'tag_pair_kept',
  {
    ownerId: owner(),
    tagId: text('tag_id')
      .notNull()
      .references(() => tag.id, { onDelete: 'cascade' }),
    otherTagId: text('other_tag_id')
      .notNull()
      .references(() => tag.id, { onDelete: 'cascade' })
  },
  (t) => [primaryKey({ columns: [t.tagId, t.otherTagId] })]
);

/**
 * A note merged into another: kept so a shot saved later with the old id gets the note it went
 * into. No foreign key: the merged note is gone, and the kept one may be merged in turn.
 */
export const tagMerged = sqliteTable('tag_merged', {
  tagId: text('tag_id').primaryKey(),
  ownerId: owner(),
  intoTagId: text('into_tag_id').notNull()
});

export const shotTag = sqliteTable(
  'shot_tag',
  {
    shotId: text('shot_id')
      .notNull()
      .references(() => shot.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tag.id)
  },
  (t) => [primaryKey({ columns: [t.shotId, t.tagId] }), index('shot_tag_tag').on(t.tagId)]
);

/**
 * One wide row per shot for Insights and Home's graph (docs/SPEC.md §5): the shot, its recipe, bean
 * and gear. Values stay as stored (thousandths, UTC milliseconds); the ratio, local day, week and roast
 * age need the user's time zone or the units module, so `src/lib/server/insights/facts.ts` adds them.
 * Archived gear and routines still count: their shots happened (docs/SPEC.md §1.7).
 *
 * Not created by a migration: SQLite cannot rebuild a table (the way drizzle-kit changes a column) while
 * a view reads it. `openDatabase` drops the view before migrating and creates it again from
 * `SHOT_FACTS_SQL` after, so it always matches this code.
 */
export const shotFacts = sqliteView('shot_facts', {
  shotId: text('shot_id').notNull(),
  ownerId: text('owner_id').notNull(),
  recipeId: text('recipe_id').notNull(),
  beanId: text('bean_id').notNull(),
  beanName: text('bean_name').notNull(),
  machineId: text('machine_id').notNull(),
  method: text('method', { enum: BREW_METHODS }).notNull(),
  grinderId: text('grinder_id').notNull(),
  grinderName: text('grinder_name').notNull(),
  grindStep: integer('grind_step').notNull(),
  basketId: text('basket_id'),
  basketName: text('basket_name'),
  routineId: text('routine_id'),
  routineName: text('routine_name'),
  brewedAt: integer('brewed_at').notNull(),
  score: integer('score'),
  balance: integer('balance'),
  body: integer('body'),
  sweetness: integer('sweetness'),
  aftertaste: integer('aftertaste'),
  dose: integer('dose').notNull(),
  yield: integer('yield'),
  time: integer('time'),
  grind: integer('grind').notNull(),
  recipeDose: integer('recipe_dose').notNull(),
  roastDate: text('roast_date').notNull(),
  process: text('process', { enum: ['washed', 'natural', 'honey', 'anaerobic', 'other'] }),
  countryCode: text('country_code'),
  roaster: text('roaster'),
  roastLevel: text('roast_level', { enum: ['light', 'medium_light', 'medium', 'dark'] }),
  recipeShots: integer('recipe_shots').notNull(),
  setup: text('setup', { mode: 'json' }).$type<SetupSnapshot>().notNull()
}).existing();

export const SHOT_FACTS_SQL = `create view shot_facts as select
    s.id as shot_id, s.owner_id, s.recipe_id, r.bean_id, b.name as bean_name, r.machine_id,
    r.method, r.grinder_id, g.name as grinder_name, json_extract(g.spec, '$.dial.step') as grind_step,
    r.basket_id, k.name as basket_name, r.routine_id, rt.name as routine_name,
    s.brewed_at, s.score, s.balance, s.body, s.sweetness, s.aftertaste, s.dose, s.yield, s.time,
    r.grind, r.dose as recipe_dose, b.roast_date, b.process, b.country_code, b.roaster, b.roast_level,
    (select count(*) from shot o where o.recipe_id = s.recipe_id) as recipe_shots, r.setup
  from shot s
  join recipe r on r.id = s.recipe_id
  join bean b on b.id = r.bean_id
  join gear g on g.id = r.grinder_id
  left join gear k on k.id = r.basket_id
  left join routine rt on rt.id = r.routine_id`;
