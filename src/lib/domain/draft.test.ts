import { describe, expect, it } from 'vitest';
import type { ShotState } from '../components/shot-state';
import {
  clearDrafts,
  draftForm,
  endDraft,
  fitsForm,
  keepDraft,
  pruneDrafts,
  restoreDraft,
  DRAFT_MAX_AGE,
  type Draft
} from './draft';

const ME = 'user-me';
const OTHER = 'user-other';
const noTaste = { score: null, balance: null, body: null, sweetness: null, aftertaste: null };

const shot = (id: string, over: Partial<ShotState> = {}): ShotState => ({
  id,
  beanId: 'bean-guji',
  machineId: 'machine',
  grinderId: 'grinder',
  basketId: null,
  routineId: null,
  grind: 1600,
  dose: 18000,
  setup: { features: {}, routine: null },
  yield: 36000,
  time: 28000,
  taste: { ...noTaste },
  tagIds: [],
  newTagNames: [],
  notes: null,
  ...over
});

const NEW = draftForm(null);
const BASIS = 'bean-guji:last_shot';

describe('the shot form draft', () => {
  it('a value entered is kept and restored when the form opens again', () => {
    const start = shot('s1');
    const drafts = keepDraft([], ME, NEW, BASIS, shot('s1', { grind: 1700 }), start);
    expect(restoreDraft(drafts, ME, NEW, BASIS, shot('s1'))).toEqual({
      shot: shot('s1', { grind: 1700 }),
      drafts
    });
  });

  it("a new shot's draft keeps its id, so saving it again after a Save that reached the server is still one shot", () => {
    const drafts = keepDraft([], ME, NEW, BASIS, shot('saved', { grind: 1700 }), shot('saved'));
    expect(restoreDraft(drafts, ME, NEW, BASIS, shot('s1')).shot).toEqual(
      shot('saved', { grind: 1700 })
    );
    // An edit is one shot: its id stays too.
    const form = draftForm('s9');
    const edit = keepDraft([], ME, form, 'b', shot('s9', { notes: 'x' }), shot('s9'));
    expect(restoreDraft(edit, ME, form, 'b', shot('s9')).shot?.id).toBe('s9');
  });

  it('a draft older than its age limit is dropped; a newer one, or one without a time, stays', () => {
    const now = 1_000_000_000_000;
    const old = keepDraft(
      [],
      ME,
      NEW,
      BASIS,
      shot('s1', { grind: 1700 }),
      shot('s1'),
      now - DRAFT_MAX_AGE - 1
    );
    const fresh = keepDraft(
      [],
      ME,
      draftForm('s9'),
      'b',
      shot('s9', { notes: 'x' }),
      shot('s9'),
      now - 1000
    );
    const timeless = { ...fresh[0], form: draftForm('s8'), keptAt: undefined } as unknown as Draft;
    expect(pruneDrafts([...old, ...fresh, timeless], now)).toEqual([...fresh, timeless]);
  });

  it('a form left as it opened keeps no draft', () => {
    const changed = keepDraft([], ME, NEW, BASIS, shot('s1', { grind: 1700 }), shot('s1'));
    expect(keepDraft(changed, ME, NEW, BASIS, shot('s1'), shot('s1'))).toEqual([]);
    // A new shot gets a new id each time the form opens: the id alone is no change.
    expect(keepDraft([], ME, NEW, BASIS, shot('s2'), shot('s1'))).toEqual([]);
  });

  it('Save and Back end the draft', () => {
    const drafts = keepDraft([], ME, NEW, BASIS, shot('s1', { grind: 1700 }), shot('s1'));
    expect(endDraft(drafts, ME, NEW)).toEqual([]);
    expect(restoreDraft(endDraft(drafts, ME, NEW), ME, NEW, BASIS, shot('s1')).shot).toBeNull();
  });

  it('another bean or "Use last shot recipe" starts a new shot again, without the draft', () => {
    const drafts = keepDraft([], ME, NEW, BASIS, shot('s1', { grind: 1700 }), shot('s1'));
    for (const basis of ['bean-kenya:last_shot', 'bean-guji:brew_next'])
      expect(restoreDraft(drafts, ME, NEW, basis, shot('s1'))).toEqual({
        shot: null,
        drafts: []
      });
  });

  it('an edit keeps its draft with another bean', () => {
    const form = draftForm('s9');
    const drafts = keepDraft([], ME, form, 'bean-guji', shot('s9', { time: 30000 }), shot('s9'));
    expect(restoreDraft(drafts, ME, form, 'bean-kenya', shot('s9')).shot).toEqual(
      shot('s9', { time: 30000 })
    );
    // The new shot's draft and the edit's are apart.
    expect(restoreDraft(drafts, ME, NEW, 'bean-guji', shot('s1')).shot).toBeNull();
  });

  it('one draft per form, the latest values winning', () => {
    let drafts: Draft[] = [];
    drafts = keepDraft(drafts, ME, NEW, BASIS, shot('s1', { grind: 1700 }), shot('s1'));
    drafts = keepDraft(drafts, ME, NEW, BASIS, shot('s1', { grind: 1800 }), shot('s1'));
    drafts = keepDraft(drafts, ME, draftForm('s9'), 'b', shot('s9', { notes: 'x' }), shot('s9'));
    expect(drafts).toHaveLength(2);
    expect(restoreDraft(drafts, ME, NEW, BASIS, shot('s1')).shot?.grind).toBe(1800);
  });

  it("drafts are the account's own, and signing out leaves none of them", () => {
    let drafts = keepDraft([], ME, NEW, BASIS, shot('s1', { grind: 1700 }), shot('s1'));
    drafts = keepDraft(drafts, OTHER, NEW, BASIS, shot('s2', { grind: 1500 }), shot('s2'));
    expect(restoreDraft(drafts, OTHER, NEW, BASIS, shot('s1')).shot?.grind).toBe(1500);
    expect(clearDrafts(drafts, ME).map((d) => d.ownerId)).toEqual([OTHER]);
  });

  it('a draft kept by an earlier version of the app, with other values, is not restored', () => {
    expect(fitsForm(shot('s1', { grind: 1700 }), shot('s1'))).toBe(true);
    const older: Partial<ShotState> = shot('s1');
    delete older.notes;
    expect(fitsForm(older as ShotState, shot('s1'))).toBe(false);
    const oldTaste = { ...shot('s1'), taste: { score: 7 } } as unknown as ShotState;
    expect(fitsForm(oldTaste, shot('s1'))).toBe(false);
  });

  it('a change that waits for the shot since the draft began opens instead of the draft', () => {
    const form = draftForm('s9');
    const drafts = keepDraft([], ME, form, 'b', shot('s9', { grind: 1700 }), shot('s9'));
    // A score given offline since then: the form now starts from it.
    const now = shot('s9', { taste: { ...noTaste, score: 8 } });
    expect(restoreDraft(drafts, ME, form, 'b', now)).toEqual({ shot: null, drafts: [] });
  });

  it('a reload after switching an edit to another bean keeps the values entered', () => {
    const form = draftForm('s9');
    const entered = shot('s9', { beanId: 'bean-kenya', time: 30000 });
    const drafts = keepDraft([], ME, form, 'bean-guji', entered, shot('s9'));
    // Reloaded on the new bean, the form starts from the shot with that bean.
    const now = shot('s9', { beanId: 'bean-kenya' });
    expect(restoreDraft(drafts, ME, form, 'bean-kenya', now).shot).toEqual(entered);
  });
});
