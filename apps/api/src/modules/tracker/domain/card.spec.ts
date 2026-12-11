import { describe, expect, it } from 'vitest';
import { type Card, moveCard, newCard, noReplyCutoff } from './card.js';
import { STAGES } from './vocabulary.js';

const SAVED = new Date('2026-12-01T09:00:00.000Z');
const APPLIED = new Date('2026-12-03T10:00:00.000Z');
const NOW = new Date('2026-12-10T08:30:00.000Z');

const saved = newCard(SAVED);
const applied: Card = {
  ...saved,
  stage: 'applied',
  appliedAt: APPLIED,
  appliedHow: 'extension',
  stageChangedAt: APPLIED,
};

describe('a new card', () => {
  it('is saved, with no reason, no applied date, and changed when it was saved', () => {
    expect(saved).toEqual({
      stage: 'saved',
      closedReason: null,
      savedAt: SAVED,
      appliedAt: null,
      appliedHow: null,
      stageChangedAt: SAVED,
    });
  });
});

describe('moving a card', () => {
  it('goes from any stage to any other stage', () => {
    for (const from of STAGES) {
      for (const to of STAGES.filter((s) => s !== from)) {
        const card: Card = {
          ...applied,
          stage: from,
          closedReason: from === 'closed' ? 'no_reply' : null,
        };
        const moved = moveCard(card, { stage: to }, NOW);
        expect(moved?.stage, `${from} to ${to}`).toBe(to);
        expect(moved?.stageChangedAt).toEqual(NOW);
        expect(moved?.savedAt).toEqual(SAVED);
      }
    }
  });

  it('the first move to applied records when, and how it was learned', () => {
    expect(moveCard(saved, { stage: 'applied', appliedHow: 'extension' }, NOW)).toEqual({
      ...saved,
      stage: 'applied',
      appliedAt: NOW,
      appliedHow: 'extension',
      stageChangedAt: NOW,
    });
  });

  it('applied with no word on how it was learned is the user saying so', () => {
    expect(moveCard(saved, { stage: 'applied' }, NOW)?.appliedHow).toBe('by_hand');
  });

  it('a card moved back to Saved was not applied to; applying again sets when and how', () => {
    const back = moveCard(applied, { stage: 'saved' }, NOW)!;
    expect(back).toMatchObject({ stage: 'saved', appliedAt: null, appliedHow: null });
    const again = moveCard(back, { stage: 'applied', appliedHow: 'by_hand' }, NOW)!;
    expect(again).toMatchObject({ stage: 'applied', appliedAt: NOW, appliedHow: 'by_hand' });
  });

  it('a card moved on, or back to Applied, keeps its first applied date', () => {
    const on = moveCard(applied, { stage: 'interviewing' }, NOW)!;
    expect(on).toMatchObject({ appliedAt: APPLIED, appliedHow: 'extension' });
    const back = moveCard(on, { stage: 'applied', appliedHow: 'by_hand' }, NOW)!;
    expect(back).toMatchObject({ stage: 'applied', appliedAt: APPLIED, appliedHow: 'extension' });
  });

  it('interviewing, offer or rejected without ever applying records no applied date: none is known', () => {
    for (const stage of ['interviewing', 'offer', 'rejected'] as const) {
      const moved = moveCard(saved, { stage, appliedHow: 'assistant' }, NOW);
      expect(moved, stage).toMatchObject({ stage, appliedAt: null, appliedHow: null });
    }
  });

  it('a closed card has a reason, not_interested unless another is given; leaving Closed clears it', () => {
    expect(moveCard(saved, { stage: 'closed' }, NOW)?.closedReason).toBe('not_interested');
    const closed = moveCard(saved, { stage: 'closed', closedReason: 'job_closed' }, NOW)!;
    expect(closed.closedReason).toBe('job_closed');
    expect(moveCard(closed, { stage: 'saved' }, NOW)?.closedReason).toBeNull();
  });

  it('a move to the stage it is in changes nothing (data rule 3)', () => {
    for (const stage of STAGES) {
      const card: Card = {
        ...applied,
        stage,
        closedReason: stage === 'closed' ? 'no_reply' : null,
      };
      expect(moveCard(card, { stage, appliedHow: 'by_hand' }, NOW), stage).toBeNull();
    }
  });

  it('another reason for a closed card corrects the reason alone, not when it was closed', () => {
    const closed = moveCard(applied, { stage: 'closed', closedReason: 'no_reply' }, APPLIED)!;
    expect(moveCard(closed, { stage: 'closed', closedReason: 'no_reply' }, NOW)).toBeNull();
    expect(moveCard(closed, { stage: 'closed', closedReason: 'not_interested' }, NOW)).toEqual({
      ...closed,
      closedReason: 'not_interested',
    });
  });

  it('a clock a little behind the one that saved the card never dates a move before the save', () => {
    const behind = new Date(SAVED.getTime() - 1500);
    expect(moveCard(saved, { stage: 'applied' }, behind)).toMatchObject({
      appliedAt: SAVED,
      stageChangedAt: SAVED,
    });
  });
});

describe('no reply', () => {
  it('an Applied card last changed 30 days ago or earlier has had no reply', () => {
    expect(noReplyCutoff(NOW)).toEqual(new Date('2026-11-10T08:30:00.000Z'));
  });
});
