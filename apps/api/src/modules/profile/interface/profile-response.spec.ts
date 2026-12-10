import { FIELDS, ProfileResponse } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { PROFILE_FIELDS } from '../domain/fields.js';
import { profileResponse, readAnswers } from './profile-response.js';

const T0 = new Date('2026-12-03T10:00:00Z');
const T1 = new Date('2026-12-04T10:00:00Z');

describe("the profile's fields use the shared vocabulary", () => {
  it('PROFILE_FIELDS equals FIELDS in packages/shared, in order', () => {
    expect([...PROFILE_FIELDS]).toEqual([...FIELDS]);
  });
});

describe('readAnswers', () => {
  it('reads saved groups through the contract', () => {
    expect(
      readAnswers({ home: { country: 'PT', city: 'Porto' }, citizenships: ['PT'], notes: 'Hi' }),
    ).toEqual({ home: { country: 'PT', city: 'Porto' }, citizenships: ['PT'], notes: 'Hi' });
  });

  it('leaves out a group that no longer fits the contract, and keys it does not know', () => {
    expect(
      readAnswers({
        voluntary: { gender: 'no_longer_a_choice' },
        work: { relocate: true },
        retired: { x: 1 },
      }),
    ).toEqual({ work: { relocate: true } });
  });
});

describe('profileResponse', () => {
  it('a user who saved nothing gets the empty profile, with a CV when they have one', () => {
    expect(profileResponse({ profile: null, resume: null })).toEqual({
      field: null,
      answers: {},
      resume: null,
      onboardedAt: null,
      updatedAt: null,
      notifyWhenFieldOpens: false,
    });
    const withCv = profileResponse({
      profile: null,
      resume: { fileName: 'cv.pdf', sizeBytes: 10, uploadedAt: T1 },
    });
    expect(withCv.resume).toEqual({
      fileName: 'cv.pdf',
      sizeBytes: 10,
      uploadedAt: T1.toISOString(),
    });
  });

  it('a saved profile, dates as ISO text, and it fits the shared ProfileResponse', () => {
    const body = profileResponse({
      profile: {
        field: 'finance',
        answers: { notes: 'Hi' },
        onboardedAt: T1,
        fieldNotifyAt: T1,
        createdAt: T0,
        updatedAt: T1,
      },
      resume: null,
    });
    expect(body).toEqual({
      field: 'finance',
      answers: { notes: 'Hi' },
      resume: null,
      onboardedAt: T1.toISOString(),
      updatedAt: T1.toISOString(),
      notifyWhenFieldOpens: true,
    });
    expect(ProfileResponse.parse(body)).toEqual(body);
  });

  it('says only whether you asked to be emailed, never when', () => {
    const body = profileResponse({
      profile: {
        field: 'law',
        answers: {},
        onboardedAt: null,
        fieldNotifyAt: null,
        createdAt: T0,
        updatedAt: T1,
      },
      resume: null,
    });
    expect(body.notifyWhenFieldOpens).toBe(false);
  });
});
