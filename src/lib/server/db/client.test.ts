import { cpSync, mkdtempSync, readFileSync, rmSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { accountNamed } from '../auth/account';
import { isDatabaseReachable, openDatabase } from './client';
import { MIGRATIONS_FOLDER } from './paths';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-db-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('openDatabase', () => {
  it('creates the SQLite file and its folder, and applies the migrations', () => {
    const path = join(dir, 'nested', 'coffee-nerd.db');
    const db = openDatabase(path);

    expect(existsSync(path)).toBe(true);
    const applied = db.all<{ hash: string }>(sql`select hash from __drizzle_migrations`);
    expect(applied.length).toBeGreaterThan(0);
  });

  it('opening an existing database again does not re-apply migrations', () => {
    const path = join(dir, 'reopen.db');
    const count = () =>
      openDatabase(path).get<{ n: number }>(sql`select count(*) as n from __drizzle_migrations`)?.n;

    expect(count()).toBe(count());
  });

  it('a later migration can rebuild a table the shot facts view reads', () => {
    const path = join(dir, 'rebuild.db');
    openDatabase(path); // the view now exists
    // A migration as drizzle-kit writes one for a column change: copy, drop, rename.
    const folder = join(dir, 'rebuild-migrations');
    cpSync(MIGRATIONS_FOLDER, folder, { recursive: true });
    writeFileSync(
      join(folder, '9999_rebuild_gear.sql'),
      'CREATE TABLE `__new_gear` AS SELECT * FROM `gear`;--> statement-breakpoint\n' +
        'DROP TABLE `gear`;--> statement-breakpoint\n' +
        'ALTER TABLE `__new_gear` RENAME TO `gear`;'
    );
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
    journal.entries.push({
      idx: journal.entries.length,
      version: '6',
      when: Date.now(),
      tag: '9999_rebuild_gear',
      breakpoints: true
    });
    writeFileSync(journalPath, JSON.stringify(journal));

    const db = openDatabase(path, folder);
    expect(db.all(sql`select * from shot_facts`)).toEqual([]);
  });

  it('uses write-ahead logging and enforces foreign keys', () => {
    const db = openDatabase(join(dir, 'pragmas.db'));

    expect(db.get<{ journal_mode: string }>(sql`pragma journal_mode`)?.journal_mode).toBe('wal');
    expect(db.get<{ foreign_keys: number }>(sql`pragma foreign_keys`)?.foreign_keys).toBe(1);
  });
});

describe('isDatabaseReachable', () => {
  it('is true for an open database', () => {
    expect(isDatabaseReachable(openDatabase(join(dir, 'health.db')))).toBe(true);
  });

  it('is false once the connection is closed', () => {
    const db = openDatabase(join(dir, 'closed.db'));
    db.$client.close();

    expect(isDatabaseReachable(db)).toBe(false);
  });
});

describe('migration 0003_basket_brand_size', () => {
  it('an existing basket is split once into brand and size', () => {
    const db = openDatabase(join(dir, 'baskets.db'));
    const raw = db.$client;
    const owner = raw.prepare(
      "insert into user (id, name, name_key, password_hash, created_at, updated_at) values ('u', 'U', 'u', 'x', 0, 0)"
    );
    owner.run();
    const add = raw.prepare(
      'insert into gear (id, owner_id, kind, name, spec, created_at, updated_at) values (?, \'u\', \'basket\', ?, \'{"type":"precision","shotSize":"double"}\', 0, 0)'
    );
    add.run('a', 'VST 18 g');
    add.run('b', 'Stock double');
    add.run('c', 'IMS E61 18.5 g');
    add.run('d', 'Gaggia E61 g');
    const migration = readFileSync(
      join(process.cwd(), 'drizzle/0003_basket_brand_size.sql'),
      'utf8'
    );
    for (const statement of migration.split('--> statement-breakpoint')) raw.exec(statement);
    const rows = raw.prepare('select id, name, spec from gear order by id').all() as {
      id: string;
      name: string;
      spec: string;
    }[];
    expect(rows.map((r) => [r.name, JSON.parse(r.spec)])).toEqual([
      ['VST · 18 g', { type: 'precision', shotSize: 'double', brand: 'VST', sizeG: 18000 }],
      ['Stock double', { type: 'precision', shotSize: 'double', brand: 'Stock double' }],
      // A brand that ends in digits keeps them; only a separate size is split off.
      [
        'IMS E61 · 18.5 g',
        { type: 'precision', shotSize: 'double', brand: 'IMS E61', sizeG: 18500 }
      ],
      ['Gaggia E61 g', { type: 'precision', shotSize: 'double', brand: 'Gaggia E61 g' }]
    ]);
    // Running it again changes nothing.
    for (const statement of migration.split('--> statement-breakpoint')) raw.exec(statement);
    expect(raw.prepare("select name from gear where id = 'a'").get()).toEqual({
      name: 'VST · 18 g'
    });
  });
});

/** A copy of the migrations before `index`, as a server from before it had them. */
function migrationsBefore(index: number) {
  const before = mkdtempSync(join(dir, 'migrations-'));
  cpSync(MIGRATIONS_FOLDER, before, { recursive: true });
  const journalPath = join(before, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8'));
  for (const entry of journal.entries.filter((e: { idx: number }) => e.idx >= index))
    rmSync(join(before, `${entry.tag}.sql`));
  journal.entries = journal.entries.filter((e: { idx: number }) => e.idx < index);
  writeFileSync(journalPath, JSON.stringify(journal));
  return before;
}

describe('migration 0009_administrator', () => {
  const migrationsBefore0009 = () => migrationsBefore(9);

  it('marks today’s one account, the oldest, as the administrator', () => {
    const path = join(dir, 'administrator.db');
    const old = openDatabase(path, migrationsBefore0009());
    const add = old.$client.prepare(
      "insert into user (id, name, password_hash, created_at, updated_at) values (?, ?, 'x', ?, ?)"
    );
    // Rows written straight into the database: a later one first, and two at the same time.
    add.run('b-later', 'Later', 2, 2);
    add.run('a-first', 'First', 1, 1);
    add.run('a-same-time', 'Same time', 1, 1);
    old.$client.close();

    const db = openDatabase(path);
    const rows = db.$client.prepare('select id, is_admin from user order by id').all();
    expect(rows).toEqual([
      { id: 'a-first', is_admin: 1 },
      { id: 'a-same-time', is_admin: 0 },
      { id: 'b-later', is_admin: 0 }
    ]);
  });

  it('runs on an empty database and leaves it without accounts', () => {
    const db = openDatabase(join(dir, 'administrator-empty.db'));
    expect(db.$client.prepare('select count(*) as n from user').get()).toEqual({ n: 0 });
    const columns = db.$client.prepare('pragma table_info(user)').all() as { name: string }[];
    expect(columns.map((c) => c.name)).toContain('is_admin');
  });
});

describe('migration 0011_account_name_key', () => {
  it('gives existing accounts the key of their name ignoring case, also beyond ASCII', () => {
    const path = join(dir, 'name-key.db');
    const old = openDatabase(path, migrationsBefore(11));
    const add = old.$client.prepare(
      "insert into user (id, name, password_hash, created_at, updated_at) values (?, ?, 'x', ?, ?)"
    );
    add.run('a', 'Åse', 1, 1);
    add.run('b', ' Bea ', 2, 2);
    // The same name typed two ways (only in a database edited by hand: before 0011 there was one
    // account). The server still opens it; sign-in finds the older one by name.
    add.run('c', 'Jos\u00E9', 3, 3);
    add.run('d', 'Jose\u0301', 4, 4);
    old.$client.close();

    const db = openDatabase(path);
    const keys = db.$client.prepare('select id, name_key from user order by id').all();
    expect(keys).toEqual([
      { id: 'a', name_key: 'åse' },
      { id: 'b', name_key: 'bea' },
      { id: 'c', name_key: 'jos\u00E9' },
      { id: 'd', name_key: 'jose\u0301' }
    ]);
    expect(accountNamed(db, 'Jose\u0301')?.id).toBe('c');
    expect(() =>
      db.$client
        .prepare(
          "insert into user (id, name, name_key, password_hash, created_at, updated_at) values ('e', 'ÅSE', 'åse', 'x', 5, 5)"
        )
        .run()
    ).toThrow(/UNIQUE/);
  });
});
