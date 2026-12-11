import { describe, expect, it } from 'vitest';
import { type Card, newCard } from './card.js';
import { markApplied } from './mark-applied.js';

const SAVED = new Date('2026-12-01T09:00:00Z');
const APPLIED = new Date('2026-12-02T09:00:00Z');
const NOW = new Date('2026-12-11T09:00:00Z');
const card = (over: Partial<Card>): Card => ({ ...newCard(SAVED), ...over });

describe('the extension saw the site confirm an application', () => {
  it('a saved card, or one closed before anyone applied, is now applied', () => {
    const applied = {
      stage: 'applied',
      closedReason: null,
      appliedAt: NOW,
      appliedHow: 'extension',
      stageChangedAt: NOW,
      savedAt: SAVED,
    };
    expect(markApplied(card({}), 'extension', NOW)).toEqual(applied);
    expect(
      markApplied(card({ stage: 'closed', closedReason: 'not_interested' }), 'extension', NOW),
    ).toEqual(applied);
  });

  it.each([
    card({ stage: 'applied', appliedAt: APPLIED, appliedHow: 'by_hand' }),
    card({ stage: 'interviewing' }),
    card({ stage: 'offer', appliedAt: APPLIED, appliedHow: 'by_hand' }),
    card({ stage: 'rejected' }),
    card({
      stage: 'closed',
      closedReason: 'no_reply',
      appliedAt: APPLIED,
      appliedHow: 'extension',
    }),
  ])('a card already past that is never moved back: $stage', (later) => {
    expect(markApplied(later, 'extension', NOW)).toBeNull();
  });
});
