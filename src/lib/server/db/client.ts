import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import Database from 'better-sqlite3';
import { eq, sql } from 'drizzle-orm';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import type { RunResult } from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { accountNameKey } from '../auth/account-name.js';
import { MIGRATIONS_FOLDER } from './paths';
import { rematchRecipesByDose } from './rematch';
import * as schema from './schema';

export type Db = BetterSQLite3Database<typeof schema> & { $client: Database.Database };
/** The database or a transaction on it: what repository functions take, so they compose in one transaction. */
export type Queryable = BaseSQLiteDatabase<'sync', RunResult, typeof schema>;

/** Opens (creating if needed) the SQLite file at `path`, applies all migrations and the one-time dose rematch. */
export function openDatabase(path: string, migrationsFolder = MIGRATIONS_FOLDER): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const client = new Database(path);
  client.pragma('journal_mode = WAL');
  client.pragma('foreign_keys = ON');
  const db = drizzle(client, { schema });
  // Views are made after migrating, so a migration can rebuild the tables they read (schema.ts).
  client.exec('drop view if exists shot_facts');
  migrate(db, { migrationsFolder });
  client.exec(schema.SHOT_FACTS_SQL);
  rematchRecipesByDose(db);
  refreshAccountNameKeys(db);
  return db;
}

/**
 * Sets `user.name_key` to the key app code computes (migration 0011 can only approximate it with
 * SQLite's ASCII-only lower()). Cheap: one row per account. Two names cannot share a key in a real
 * database: before migration 0011 a server had one account (adding accounts came with it). Should a
 * database edited by hand hold two (one typed with a combining accent), the later keeps its provisional
 * key so the server still starts, but sign-in finds only the older one by name; the later one needs a
 * new name in the database. The server says so in its log.
 */
export function refreshAccountNameKeys(db: Db): void {
  // Opened with fewer migrations (tests of older migrations): there is no key yet.
  const columns = db.$client.prepare('pragma table_info(user)').all() as { name: string }[];
  if (!columns.some((c) => c.name === 'name_key')) return;
  for (const row of db
    .select({ id: schema.user.id, name: schema.user.name, nameKey: schema.user.nameKey })
    .from(schema.user)
    .orderBy(schema.user.createdAt, schema.user.id)
    .all()) {
    const key = accountNameKey(row.name);
    if (key === row.nameKey) continue;
    try {
      db.update(schema.user).set({ nameKey: key }).where(eq(schema.user.id, row.id)).run();
    } catch (failure) {
      if (!String(failure).includes('UNIQUE')) throw failure;
      console.warn(
        `Account "${row.name}" has the same name as an older account ignoring case: it cannot sign in by name.`
      );
    }
  }
}

/** True when the database answers a trivial query. Used by `/health`. */
export function isDatabaseReachable(db: Db): boolean {
  try {
    return db.get<{ ok: number }>(sql`select 1 as ok`)?.ok === 1;
  } catch {
    return false;
  }
}
