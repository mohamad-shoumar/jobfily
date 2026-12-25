import type { Application } from '@jobfily/shared';
import { describe, expect, it, vi } from 'vitest';
import { columnsOf, dateLine, moveChoices, optimisticMove, reasonLine } from './board';

const NOW = new Date('2026-12-10T08:00:00.000Z');

const card = (over: Partial<Application> = {}): Application => ({
  jobId: '1',
  title: 'Backend Engineer',
  company: 'Example Labs',
  url: 'https://jobs.example.com/1',
  jobStatus: 'open',
  arrangement: 'remote',
  countries: ['DE'],
  stage: 'saved',
  closedReason: null,
  savedAt: '2026-12-01T09:00:00.000Z',
  appliedAt: null,
  appliedHow: null,
  stageChangedAt: '2026-12-01T09:00:00.000Z',
  autofill: null,
  keptAnswers: 0,
  ...over,
});

describe('the board', () => {
  it('has one column per stage, in order, each with its cards, the last changed first', () => {
    const columns = columnsOf([
      card({ jobId: '1' }),
      card({ jobId: '2', stageChangedAt: '2026-12-05T09:00:00.000Z' }),
      card({ jobId: '3', stage: 'offer' }),
    ]);
    expect(columns.map((c) => c.name)).toEqual([
      'Saved',
      'Applied',
      'Interviewing',
      'Offer',
      'Rejected',
      'Closed',
    ]);
    expect(columns.map((c) => c.cards.map((a) => a.jobId))).toEqual([
      ['2', '1'],
      [],
      [],
      ['3'],
      [],
      [],
    ]);
  });

  it('a card can move to every stage but its own', () => {
    expect(moveChoices('applied').map((c) => c.stage)).toEqual([
      'saved',
      'interviewing',
      'offer',
      'rejected',
      'closed',
    ]);
  });
});

describe('what a card says', () => {
  it('when it was saved, or applied to once it was; the year only when it is another one', () => {
    expect(dateLine(card(), NOW)).toBe('Saved 1 Dec');
    const applied = { stage: 'applied', appliedHow: 'by_hand' } as const;
    expect(dateLine(card({ ...applied, appliedAt: '2026-12-03T10:00:00.000Z' }), NOW)).toBe(
      'Applied 3 Dec',
    );
    expect(dateLine(card({ ...applied, appliedAt: '2025-12-03T10:00:00.000Z' }), NOW)).toBe(
      'Applied 3 Dec 2025',
    );
  });

  it('the day is the one it was where the user is', () => {
    vi.stubEnv('TZ', 'America/Los_Angeles');
    const evening = '2026-12-11T01:30:00.000Z';
    expect(dateLine(card({ stage: 'applied', appliedAt: evening }), new Date(evening))).toBe(
      'Applied 10 Dec',
    );
    vi.unstubAllEnvs();
  });

  it('an interview with no known applied date never claims one', () => {
    expect(dateLine(card({ stage: 'interviewing' }), NOW)).toBe('Saved 1 Dec');
  });

  it('why it is closed, in words', () => {
    const closed = (closedReason: Application['closedReason']) =>
      reasonLine(card({ stage: 'closed', closedReason }));
    expect(closed('no_reply')).toBe('No reply in 30 days');
    expect(closed('job_closed')).toBe('The job closed');
    expect(closed('not_interested')).toBe('Not interested');
  });

  it('a card not applied to yet says so when the posting is gone', () => {
    expect(reasonLine(card({ jobStatus: 'closed' }))).toBe('No longer open');
    expect(reasonLine(card())).toBeNull();
    expect(reasonLine(card({ stage: 'applied', jobStatus: 'closed' }))).toBeNull();
  });
});

describe('a move, shown before the api answers', () => {
  it('the first move to applied dates it now; a later one keeps the date', () => {
    const applied = optimisticMove(card(), { stage: 'applied' }, NOW);
    expect(applied).toMatchObject({
      stage: 'applied',
      appliedAt: NOW.toISOString(),
      stageChangedAt: NOW.toISOString(),
    });
    const later = new Date('2026-12-20T08:00:00.000Z');
    const on = optimisticMove(applied, { stage: 'interviewing' }, later);
    expect(optimisticMove(on, { stage: 'applied' }, later).appliedAt).toBe(NOW.toISOString());
  });

  it('back in Saved it was not applied to: the next move to Applied sets the date again', () => {
    const applied = optimisticMove(card(), { stage: 'applied' }, NOW);
    const later = new Date('2026-12-20T08:00:00.000Z');
    const back = optimisticMove(applied, { stage: 'saved' }, later);
    expect(back).toMatchObject({ appliedAt: null, appliedHow: null });
    expect(optimisticMove(back, { stage: 'applied' }, later).appliedAt).toBe(later.toISOString());
  });

  it('closed by hand is not interested; leaving closed clears the reason', () => {
    const closed = optimisticMove(card(), { stage: 'closed' }, NOW);
    expect(closed.closedReason).toBe('not_interested');
    expect(optimisticMove(closed, { stage: 'saved' }, NOW).closedReason).toBeNull();
  });

  it('closed because the job is gone says so', () => {
    const move = { stage: 'closed', closedReason: 'job_closed' } as const;
    expect(reasonLine(optimisticMove(card(), move, NOW))).toBe('The job closed');
  });
});
