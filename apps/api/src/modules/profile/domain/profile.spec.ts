import { describe, expect, it } from 'vitest';
import { applyChange, emptyProfile, mergeAnswers, type StoredProfile } from './profile.js';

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
