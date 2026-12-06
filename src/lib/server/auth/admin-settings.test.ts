import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BlockList } from 'node:net';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { readImport } from '../../domain/import';
import { openDatabase, type Db } from '../db/client';
import { exportEverything } from '../db/export';
import { importEverything } from '../db/import';
import { user } from '../db/schema';
import { seedReferenceSetup } from '../db/seed';
import { seedShotHistory } from '../db/seed-history';
import { keepBoth, loadTags, mergeTag } from '../db/tags';
import { AccountError, addAccount, makeSsoAccount, removeAccount, signIn } from './account';
import {
  mayUnlink,
  passwordSignInOn,
  setPasswordSignIn,
  setSsoMakesAccounts,
  ssoMakesAccounts,
  storedServerSettings
} from './server-settings';
import { createSession, validateSession } from './session';
import { oidcIdentity, setOidcLink, setProxyLink, type SsoConfig } from './single-sign-on';

// Administration › Sign-in and removing an account (docs/SPEC.md §3, `server_settings` and `user`).
const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-admin-settings-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const T0 = Date.UTC(2026, 11, 6, 9, 0);
const ISSUER = 'https://id.example.home';
const NO_SSO: SsoConfig = { oidc: null, proxy: null };
const OIDC: SsoConfig = {
  oidc: { issuer: new URL(ISSUER), clientId: 'c', clientSecret: 's', name: 'Pocket ID' },
  proxy: null
};
const PROXY: SsoConfig = { oidc: null, proxy: { header: 'remote-user', trusted: new BlockList() } };
let counter = 0;

/** The seeded journal (Demo, the administrator) with its 13 weeks of shots. */
function seeded(): { db: Db; adminId: string } {
  const db = openDatabase(join(dir, `server-${counter++}.db`));
  const ids = seedReferenceSetup(db, { now: T0, name: 'Demo', passwordHash: 'x' });
  seedShotHistory(db, ids, T0);
  return { db, adminId: ids.userId };
}

/** A whole second journal for an added account: another server's seeded journal, moved in. */
async function fullJournal(db: Db, name: string): Promise<string> {
  const other = openDatabase(join(dir, `other-${counter++}.db`));
  const ids = seedReferenceSetup(other, { now: T0, name, passwordHash: 'x' });
  seedShotHistory(other, ids, T0);
  const read = readImport(JSON.stringify(exportEverything(other, ids.userId, T0)));
  if (!read.ok) throw new Error(read.problem);
  const { id } = await addAccount(db, { name, timeZone: 'UTC' }, T0);
  importEverything(db, id, read.data, T0);
  // Merged and kept-apart notes, and a sign-in: every kind of row an account can have.
  const tags = loadTags(db, id).families.flatMap((f) => f.tags);
  expect(mergeTag(db, id, tags[0].id, tags[1].id)).toBe(true);
  expect(keepBoth(db, id, tags[2].id, tags[3].id)).toBe(true);
  createSession(db, id, T0);
  return id;
}

/** Every row in the database, per table, as stored. */
function allRows(db: Db): Record<string, unknown[]> {
  const tables = db.$client
    .prepare(
      "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not like '__drizzle%' order by name"
    )
    .pluck()
    .all() as string[];
  return Object.fromEntries(
    tables.map((name) => [name, db.$client.prepare(`select * from ${name} order by rowid`).all()])
  );
}

/** The rows that belong to an account: its user row, and every row with its id as owner or user. */
function rowsOf(db: Db, accountId: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const [table, rows] of Object.entries(allRows(db))) {
    const columns = (
      db.$client.prepare(`pragma table_info(${table})`).all() as { name: string }[]
    ).map((c) => c.name);
    const key = table === 'user' ? 'id' : ['owner_id', 'user_id'].find((c) => columns.includes(c));
    if (!key) continue;
    counts[table] = (rows as Record<string, unknown>[]).filter((r) => r[key] === accountId).length;
  }
  return counts;
}

describe('removing an account and its journal', () => {
  it('leaves no row of that account, and every other account exactly as it was', async () => {
    const { db, adminId } = seeded();
    const bea = await fullJournal(db, 'Bea');
    const cleo = await fullJournal(db, 'Cleo');
    const before = rowsOf(db, bea);
    // Bea really had a full journal to remove.
    for (const table of [
      'shot',
      'recipe',
      'bean',
      'gear',
      'routine',
      'prep_step',
      'tag',
      'session'
    ])
      expect(before[table], table).toBeGreaterThan(0);
    for (const table of ['tag_merged', 'tag_pair_kept', 'user_settings', 'app_state', 'user'])
      expect(before[table], table).toBe(1);

    const beaShots = new Set(
      db.$client.prepare('select id from shot where owner_id = ?').pluck().all(bea)
    );
    const others = (rows: Record<string, unknown[]>) =>
      Object.fromEntries(
        Object.entries(rows).map(([table, list]) => [
          table,
          (list as Record<string, unknown>[]).filter(
            (r) =>
              r.owner_id !== bea &&
              r.user_id !== bea &&
              !(table === 'user' && r.id === bea) &&
              !(table === 'shot_tag' && beaShots.has(r.shot_id))
          )
        ])
      );
    const othersBefore = others(allRows(db));

    expect(removeAccount(db, adminId, bea)).toEqual({ name: 'Bea' });

    expect(Object.values(rowsOf(db, bea)).every((n) => n === 0)).toBe(true);
    expect(
      db.$client
        .prepare('select count(*) from shot_tag where shot_id in (select value from json_each(?))')
        .pluck()
        .get(JSON.stringify([...beaShots]))
    ).toBe(0);
    expect(allRows(db)).toEqual(othersBefore);
    expect(rowsOf(db, cleo).shot).toBeGreaterThan(0);
    expect(db.$client.pragma('foreign_key_check')).toEqual([]);
  });

  it('signs the account out: its sessions end with it', async () => {
    const { db, adminId } = seeded();
    const { id } = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    const token = createSession(db, id, T0);
    removeAccount(db, adminId, id);
    expect(validateSession(db, token, T0)).toBeNull();
  });

  it('never removes your own account or the last administrator, and only for the administrator', async () => {
    const { db, adminId } = seeded();
    const { id } = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    expect(() => removeAccount(db, adminId, adminId)).toThrow(
      'You cannot remove your own account.'
    );
    expect(() => removeAccount(db, id, adminId)).toThrow('Only the administrator can do this.');
    // A second administrator may remove the first, but never the other way round once one is left.
    db.update(user).set({ isAdmin: true }).where(eq(user.id, id)).run();
    removeAccount(db, id, adminId);
    expect(() => removeAccount(db, id, id)).toThrow(AccountError);
    expect(
      db
        .select()
        .from(user)
        .all()
        .map((u) => u.name)
    ).toEqual(['Bea']);
  });
});

describe('password sign-in', () => {
  let db: Db;
  let adminId: string;
  beforeEach(() => ({ db, adminId } = seeded()));

  it('is on by default, and stays on while the server has no single sign-on', () => {
    expect(storedServerSettings(db)).toEqual({ passwordSignIn: true, ssoMakesAccounts: false });
    expect(passwordSignInOn(db, NO_SSO)).toBe(true);
    expect(() => setPasswordSignIn(db, NO_SSO, adminId, false, T0)).toThrow(AccountError);
  });

  it("can be turned off only once the administrator's own account has single sign-on", async () => {
    const { id: bea } = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    setOidcLink(db, bea, oidcIdentity(ISSUER, 'bea'), T0);
    expect(() => setPasswordSignIn(db, OIDC, adminId, false, T0)).toThrow(
      'Link single sign-on to your own account in Settings first, so you can still sign in.'
    );
    // A link from another provider does not count.
    setOidcLink(db, adminId, oidcIdentity('https://elsewhere.example', 'demo'), T0);
    expect(() => setPasswordSignIn(db, OIDC, adminId, false, T0)).toThrow(AccountError);
    setOidcLink(db, adminId, oidcIdentity(`${ISSUER}/`, 'demo'), T0);
    setPasswordSignIn(db, OIDC, adminId, false, T0);
    expect(passwordSignInOn(db, OIDC)).toBe(false);
    setPasswordSignIn(db, OIDC, adminId, true, T0);
    expect(passwordSignInOn(db, OIDC)).toBe(true);
  });

  it('counts as on again when the server starts without single sign-on, or without the administrator’s method', () => {
    setProxyLink(db, adminId, 'demo', T0);
    setPasswordSignIn(db, PROXY, adminId, false, T0);
    expect(passwordSignInOn(db, PROXY)).toBe(false);
    expect(passwordSignInOn(db, NO_SSO)).toBe(true);
    // OpenID Connect instead of the proxy the administrator linked: no way in without the password.
    expect(passwordSignInOn(db, OIDC)).toBe(true);
    // Stored as off all the while: the proxy coming back turns it off again.
    expect(storedServerSettings(db).passwordSignIn).toBe(false);
  });

  it('while off, no account can unlink its last way in', () => {
    setProxyLink(db, adminId, 'demo', T0);
    const both: SsoConfig = { ...OIDC, proxy: PROXY.proxy };
    setOidcLink(db, adminId, oidcIdentity(ISSUER, 'demo'), T0);
    expect(mayUnlink(db, both, adminId, 'oidc')).toBe(true);
    setPasswordSignIn(db, both, adminId, false, T0);
    expect(mayUnlink(db, both, adminId, 'oidc')).toBe(true);
    setOidcLink(db, adminId, null, T0);
    expect(mayUnlink(db, both, adminId, 'proxy')).toBe(false);
  });
});

describe('single sign-on making accounts', () => {
  it('is off by default and stays off without single sign-on', () => {
    const { db } = seeded();
    expect(ssoMakesAccounts(db, OIDC)).toBe(false);
    setSsoMakesAccounts(db, OIDC, true, T0);
    expect(ssoMakesAccounts(db, OIDC)).toBe(true);
    expect(ssoMakesAccounts(db, NO_SSO)).toBe(false);
    expect(() => setSsoMakesAccounts(db, NO_SSO, true, T0)).toThrow(AccountError);
  });

  it('makes a linked account, not the administrator, with a unique name and no usable password', async () => {
    const { db } = seeded();
    await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    const made = await makeSsoAccount(db, { oidcSubject: oidcIdentity(ISSUER, 'b') }, ' bea ', T0);
    expect(made).toMatchObject({ name: 'bea 2', isAdmin: false, mustChangePassword: false });
    const row = db.select().from(user).where(eq(user.id, made.id)).get()!;
    expect(row.oidcSubject).toBe(oidcIdentity(ISSUER, 'b'));
    expect(row.passwordHash).toMatch(/^scrypt/);
    // Its journal starts like any new one: settings, app state and the built-in notes.
    expect(rowsOf(db, made.id)).toMatchObject({ user_settings: 1, app_state: 1, shot: 0 });
    expect(rowsOf(db, made.id).tag).toBeGreaterThan(0);
    expect(await signIn(db, 'bea 2', '')).toBeNull();
  });

  it('finds the account the same identity made, should two sign-ins race', async () => {
    const { db } = seeded();
    const [a, b] = await Promise.all([
      makeSsoAccount(db, { proxyUser: 'cleo' }, 'cleo', T0),
      makeSsoAccount(db, { proxyUser: 'cleo' }, 'cleo', T0)
    ]);
    expect(a.id).toBe(b.id);
    expect(db.select().from(user).where(eq(user.proxyUser, 'cleo')).all()).toHaveLength(1);
  });

  it('a name single sign-on gives cannot pass for an existing one with invisible or look-alike characters', async () => {
    const { db } = seeded();
    await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    const made = (subject: string, name: string) =>
      makeSsoAccount(db, { oidcSubject: oidcIdentity(ISSUER, subject) }, name, T0);
    // A zero-width space, a right-to-left override, fullwidth letters, a line break.
    expect((await made('1', 'Be\u200Ba')).name).toBe('Bea 2');
    expect((await made('2', '\u202Ebea')).name).toBe('bea 3');
    expect((await made('3', '\uFF22\uFF45\uFF41')).name).toBe('Bea 4');
    expect((await made('4', 'B\u0000e\na')).name).toBe('Be a');
    expect((await made('5', '\u200B\u2060')).name).toBe('Account');
  });

  it('takes a plain name when single sign-on gives none', async () => {
    const { db } = seeded();
    expect((await makeSsoAccount(db, { proxyUser: 'x' }, '   ', T0)).name).toBe('Account');
  });
});
