import { type Card, moveCard } from './card.js';
import type { AppliedHow } from './vocabulary.js';

/**
 * The card once something other than the user's own click learned that they applied (the site thanked
 * them for the application), or null to leave it as it is. A saved card moves to `applied`, and so
 * does one closed before anyone applied; a card that says more already (interviewing, an answer, or
 * closed after applying) is never moved back.
 */
export function markApplied(card: Card, how: AppliedHow, now: Date): Card | null {
  const before = card.stage === 'saved' || (card.stage === 'closed' && card.appliedAt === null);
  return before ? moveCard(card, { stage: 'applied', appliedHow: how }, now) : null;
}
