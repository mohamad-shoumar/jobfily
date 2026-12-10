import { describe, expect, it } from 'vitest';
import {
  applyChange,
  emptyProfile,
  mergeAnswers,
  refuseChange,
  type StoredProfile,
} from './profile.js';

const T0 = new Date('2026-12-03T10:00:00Z');
const T1 = new Date('2026-12-04T10:00:00Z');
const T2 = new Date('2026-12-05T10:00:00Z');

const saved = (over: Partial<StoredProfile> = {}): StoredProfile => ({
  ...emptyProfile(T0),
  ...over,
});

describe('mergeAnswers', () => {
  it('replaces each group the patch names whole, and keeps the groups it leaves out', () => {
    const before = {
      home: { country: 'PT', city: 'Lisbon', postalCode: '1000-001' },
      pay: { currency: 'EUR', ask: 70000 },
    };
    expect(mergeAnswers(before, { home: { country: 'DE' } })).toEqual({
      home: { country: 'DE' },
      pay: { currency: 'EUR', ask: 70000 },
    });
  });

  it('never merges inside a group: an answer cleared in the patch stays cleared', () => {
    expect(
      mergeAnswers(
        { contact: { phone: '+1 555 0100', github: 'https://github.com/sam' } },
        {
          contact: { phone: null },
        },
      ),
    ).toEqual({ contact: { phone: null } });
  });

  it('a list group is replaced too, an empty list included', () => {
    expect(mergeAnswers({ citizenships: ['PT', 'BR'] }, { citizenships: [] })).toEqual({
      citizenships: [],
    });
  });

  it('a group given as null is removed (blank), and undefined changes nothing', () => {
    expect(mergeAnswers({ notes: 'Hi', home: { city: 'Porto' } }, { notes: null })).toEqual({
      home: { city: 'Porto' },
    });
    expect(mergeAnswers({ notes: 'Hi' }, { notes: undefined })).toEqual({ notes: 'Hi' });
  });

  it('an empty patch keeps everything, and the saved answers are not changed in place', () => {
    const before = { home: { city: 'Porto' } };
    expect(mergeAnswers(before, {})).toEqual(before);
    mergeAnswers(before, { home: { city: 'Faro' } });
    expect(before).toEqual({ home: { city: 'Porto' } });
  });
});

describe('applyChange', () => {
  it('a field given replaces the saved one; null clears it; left out keeps it', () => {
    const current = saved({ field: 'finance' });
    expect(applyChange(current, { field: 'law' }, T1).field).toBe('law');
    expect(applyChange(current, { field: null }, T1).field).toBeNull();
    expect(applyChange(current, {}, T1).field).toBe('finance');
  });

  it('answers left out keep every saved group', () => {
    const current = saved({ answers: { notes: 'Hi' } });
    expect(applyChange(current, { field: 'finance' }, T1).answers).toEqual({ notes: 'Hi' });
  });

  it('onboarded sets the date the first time only, and never moves it later', () => {
    const first = applyChange(saved(), { onboarded: true }, T1);
    expect(first.onboardedAt).toEqual(T1);
    const again = applyChange(first, { onboarded: true }, T2);
    expect(again.onboardedAt).toEqual(T1);
    expect(applyChange(first, {}, T2).onboardedAt).toEqual(T1);
  });

  it('without onboarded, the date stays null', () => {
    expect(applyChange(saved(), { field: 'finance' }, T1).onboardedAt).toBeNull();
  });

  it('a save that reaches the row out of clock order never dates anything before createdAt', () => {
    const current = saved({ createdAt: T1, updatedAt: T1 });
    const next = applyChange(current, { onboarded: true }, T0);
    expect(next.updatedAt).toEqual(T1);
    expect(next.onboardedAt).toEqual(T1);
  });

  it('every change is a save: updatedAt becomes now, createdAt stays', () => {
    const next = applyChange(saved(), {}, T2);
    expect(next.updatedAt).toEqual(T2);
    expect(next.createdAt).toEqual(T0);
  });
});

describe('asking to be emailed when your field opens', () => {
  it('a new profile has not asked', () => {
    expect(emptyProfile(T0).fieldNotifyAt).toBeNull();
  });

  it('true sets the time; asking again keeps the first time', () => {
    const asked = applyChange(saved({ field: 'finance' }), { notifyWhenFieldOpens: true }, T1);
    expect(asked.fieldNotifyAt).toEqual(T1);
    const again = applyChange(asked, { notifyWhenFieldOpens: true }, T2);
    expect(again.fieldNotifyAt).toEqual(T1);
  });

  it('false clears it, and clearing when never asked is no change', () => {
    const asked = saved({ field: 'finance', fieldNotifyAt: T1 });
    expect(applyChange(asked, { notifyWhenFieldOpens: false }, T2).fieldNotifyAt).toBeNull();
    expect(applyChange(saved(), { notifyWhenFieldOpens: false }, T2).fieldNotifyAt).toBeNull();
  });

  it('a patch that leaves it out keeps it', () => {
    const asked = saved({ field: 'finance', fieldNotifyAt: T1 });
    expect(applyChange(asked, { answers: { notes: 'Hi' } }, T2).fieldNotifyAt).toEqual(T1);
  });

  it('changing the field clears it, to another field or to none', () => {
    const asked = saved({ field: 'finance', fieldNotifyAt: T1 });
    expect(applyChange(asked, { field: 'law' }, T2).fieldNotifyAt).toBeNull();
    expect(applyChange(asked, { field: 'software' }, T2).fieldNotifyAt).toBeNull();
    expect(applyChange(asked, { field: null }, T2).fieldNotifyAt).toBeNull();
  });

  it('saving the same field again is not a change: the request stays', () => {
    const asked = saved({ field: 'finance', fieldNotifyAt: T1 });
    expect(applyChange(asked, { field: 'finance' }, T2).fieldNotifyAt).toEqual(T1);
  });

  it('a new field with true in the same patch is a new request, timed now', () => {
    const asked = saved({ field: 'finance', fieldNotifyAt: T1 });
    const next = applyChange(asked, { field: 'law', notifyWhenFieldOpens: true }, T2);
    expect(next.field).toBe('law');
    expect(next.fieldNotifyAt).toEqual(T2);
  });

  it('a request that reaches the row out of clock order is never timed before createdAt', () => {
    const current = saved({ field: 'finance', createdAt: T1, updatedAt: T1 });
    expect(applyChange(current, { notifyWhenFieldOpens: true }, T0).fieldNotifyAt).toEqual(T1);
  });

  describe('refuseChange', () => {
    it('refuses true while the field is software or none: there is nothing to wait for', () => {
      expect(refuseChange(saved({ field: 'software' }), { notifyWhenFieldOpens: true })).toBe(
        'field_not_waiting',
      );
      expect(refuseChange(saved(), { notifyWhenFieldOpens: true })).toBe('field_not_waiting');
    });

    it('judges the field as the patch leaves it', () => {
      expect(refuseChange(saved(), { field: 'finance', notifyWhenFieldOpens: true })).toBeNull();
      expect(
        refuseChange(saved({ field: 'finance' }), {
          field: 'software',
          notifyWhenFieldOpens: true,
        }),
      ).toBe('field_not_waiting');
      expect(
        refuseChange(saved({ field: 'finance' }), { field: null, notifyWhenFieldOpens: true }),
      ).toBe('field_not_waiting');
    });

    it('accepts true for a field with no jobs yet, false always, and a patch without it', () => {
      expect(
        refuseChange(saved({ field: 'healthcare' }), { notifyWhenFieldOpens: true }),
      ).toBeNull();
      expect(
        refuseChange(saved({ field: 'software' }), { notifyWhenFieldOpens: false }),
      ).toBeNull();
      expect(refuseChange(saved(), { field: 'software' })).toBeNull();
    });
  });
});
