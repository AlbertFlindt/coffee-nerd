import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { methodStart } from '../../domain/method';
import { addAccount, removeAccount } from '../auth/account';
import { openDatabase, type Db } from '../db/client';
import { addGear } from '../db/gear';
import { newId } from '../db/ids';
import { apiToken, bean } from '../db/schema';
import { REFERENCE, seedReferenceSetup, type SeededIds } from '../db/seed';
import { saveShot, type ShotInput } from '../db/shots';
import { apiSummary, apiTokenState, createApiToken, revokeApiToken, userByApiToken } from './api';

const dir = mkdtempSync(join(tmpdir(), 'coffee-nerd-api-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

// Saturday 17 Oct 2026, 08:00 in Copenhagen (the seed's time zone).
const T0 = Date.UTC(2026, 9, 17, 6, 0);
const MINUTE = 60_000;
const DAY = 86_400_000;
let db: Db;
let ids: SeededIds;
let counter = 0;

beforeEach(() => {
  db = openDatabase(join(dir, `api-${counter++}.db`));
  ids = seedReferenceSetup(db, { now: T0 - 12 * DAY, name: 'Demo', passwordHash: 'x' });
});

function shotAt(brewedAt: number, overrides: Partial<ShotInput> = {}): ShotInput {
  return {
    id: newId(brewedAt),
    beanId: ids.beanId,
    machineId: ids.machineId,
    grinderId: ids.grinderId,
    basketId: ids.basketId,
    routineId: null,
    grind: 1600,
    dose: 18000,
    setup: { features: { ...REFERENCE.myFeatures }, routine: null },
    yield: 36000,
    time: 28000,
    taste: { score: 8, balance: 0, body: null, sweetness: null, aftertaste: null },
    tagIds: [],
    notes: null,
    brewedAt,
    ...overrides
  };
}
const save = (input: ShotInput) => saveShot(db, ids.userId, input, input.brewedAt).shotId;

describe('the API token', () => {
  it('is shown once and kept only as its hash; it reads its own account', () => {
    const token = createApiToken(db, ids.userId, T0);
    expect(token).toMatch(/^cn_[\w-]{43}$/);
    const stored = db.select().from(apiToken).all();
    expect(stored).toHaveLength(1);
    expect(stored[0].tokenHash).not.toContain(token);
    expect(userByApiToken(db, token, T0 + MINUTE)).toEqual({ id: ids.userId });
  });

  it('a new token replaces the old one; a revoked one reads nothing', () => {
    const first = createApiToken(db, ids.userId, T0);
    const second = createApiToken(db, ids.userId, T0 + MINUTE);
    expect(userByApiToken(db, first, T0 + 2 * MINUTE)).toBeNull();
    expect(userByApiToken(db, second, T0 + 2 * MINUTE)).toEqual({ id: ids.userId });
    expect(revokeApiToken(db, ids.userId)).toBe(true);
    expect(userByApiToken(db, second, T0 + 3 * MINUTE)).toBeNull();
    expect(revokeApiToken(db, ids.userId)).toBe(false);
  });

  it('a wrong or empty token reads nothing', () => {
    createApiToken(db, ids.userId, T0);
    expect(userByApiToken(db, 'cn_wrong', T0)).toBeNull();
    expect(userByApiToken(db, '', T0)).toBeNull();
  });

  it('Settings shows when it was made and last used', () => {
    expect(apiTokenState(db, ids.userId)).toBeNull();
    const token = createApiToken(db, ids.userId, T0);
    expect(apiTokenState(db, ids.userId)).toEqual({ createdAt: T0, lastUsedAt: null });
    userByApiToken(db, token, T0 + MINUTE);
    expect(apiTokenState(db, ids.userId)).toEqual({ createdAt: T0, lastUsedAt: T0 + MINUTE });
  });

  it('goes with its account', async () => {
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    createApiToken(db, bea.id, T0);
    removeAccount(db, ids.userId, bea.id);
    expect(db.select().from(apiToken).all()).toEqual([]);
  });
});

describe('the summary', () => {
  it('the bean on Home with grams left, and the last shot in plain units', () => {
    db.update(bean).set({ bagWeight: 250000 }).where(eq(bean.id, ids.beanId)).run();
    save(shotAt(T0 - DAY));
    const last = save(shotAt(T0, { yield: 38500, time: 27500 }));
    expect(apiSummary(db, ids.userId, T0 + MINUTE)).toEqual({
      bean: {
        id: ids.beanId,
        name: 'Guji Hambela',
        roaster: expect.any(String),
        roastDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
        roastAgeDays: expect.any(Number),
        gramsLeft: 214,
        shots: 2
      },
      lastShot: {
        id: last,
        brewedAt: new Date(T0).toISOString(),
        bean: 'Guji Hambela',
        method: 'espresso',
        grind: 1.6,
        dose: 18,
        yield: 38.5,
        water: null,
        time: 27.5,
        steep: null,
        score: 8
      }
    });
  });

  it("another method's last shot gives its water and steep time", () => {
    const brewerId = addGear(
      db,
      ids.userId,
      { kind: 'brewer', name: 'Mason jar', spec: { type: 'jar' } },
      T0
    );
    const start = methodStart('cold_brew');
    save(
      shotAt(T0, {
        machineId: brewerId,
        basketId: null,
        grind: 3000,
        dose: start.dose,
        setup: { features: start.features, routine: null },
        yield: null,
        time: null,
        taste: { score: null, balance: null, body: null, sweetness: null, aftertaste: null }
      })
    );
    expect(apiSummary(db, ids.userId, T0 + MINUTE).lastShot).toMatchObject({
      method: 'cold_brew',
      dose: 100,
      yield: null,
      water: 800,
      time: null,
      steep: 18,
      score: null
    });
  });

  it('without a bag weight or shots, null', () => {
    expect(apiSummary(db, ids.userId, T0)).toMatchObject({
      bean: { gramsLeft: null, shots: 0 },
      lastShot: null
    });
  });

  it("never another account's: a new account reads nothing", async () => {
    save(shotAt(T0));
    const bea = await addAccount(db, { name: 'Bea', timeZone: 'UTC' }, T0);
    expect(apiSummary(db, bea.id, T0 + MINUTE)).toEqual({ bean: null, lastShot: null });
  });
});
