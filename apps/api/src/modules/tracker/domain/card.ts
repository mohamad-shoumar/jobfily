import { type AppliedHow, type ClosedReason, NO_REPLY_DAYS, type Stage } from './vocabulary.js';

/** Where one job stands for one user. */
export interface Card {
  stage: Stage;
  /** Set only while the stage is `closed`. */
  closedReason: ClosedReason | null;
  savedAt: Date;
  /** When the user first applied, and how that was learned; null when no one ever said they did. */
  appliedAt: Date | null;
  appliedHow: AppliedHow | null;
  stageChangedAt: Date;
}

export interface Move {
  stage: Stage;
  /** For a move to `closed` only; `not_interested` when left out. */
  closedReason?: ClosedReason;
  /** For a move to `applied` only; `by_hand` when left out. */
  appliedHow?: AppliedHow;
}

export const newCard = (at: Date): Card => ({
  stage: 'saved',
  closedReason: null,
  savedAt: at,
  appliedAt: null,
  appliedHow: null,
  stageChangedAt: at,
});

/**
 * The card after a move, or null when the move changes nothing (data rule 3). Any stage may follow
 * any other: the user knows better than we do where an application stands.
 *
 * - The first move to `applied` records when and how, and later moves keep it, except one back to
 *   Saved: that says they did not apply, so it is cleared and the next move to `applied` sets it.
 * - Interviewing, Offer or Rejected on a card never marked applied leaves the applied date empty:
 *   the user did apply, but no one knows when, and today's date would be a guess.
 * - Giving a closed card another reason corrects the reason, not when it was closed.
 */
export function moveCard(card: Card, move: Move, now: Date): Card | null {
  if (move.stage === card.stage) {
    const { closedReason } = move;
    const corrected =
      move.stage === 'closed' && closedReason !== undefined && closedReason !== card.closedReason;
    return corrected ? { ...card, closedReason } : null;
  }
  // Another process's clock may be a little behind the one that saved the card.
  const at = now < card.savedAt ? card.savedAt : now;
  const before = move.stage === 'saved' ? { appliedAt: null, appliedHow: null } : card;
  const firstApplied = move.stage === 'applied' && card.appliedAt === null;
  return {
    ...card,
    stage: move.stage,
    closedReason: move.stage === 'closed' ? (move.closedReason ?? 'not_interested') : null,
    appliedAt: firstApplied ? at : before.appliedAt,
    appliedHow: firstApplied ? (move.appliedHow ?? 'by_hand') : before.appliedHow,
    stageChangedAt: at,
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** An Applied card last changed at this time or before has had no reply in NO_REPLY_DAYS. */
export const noReplyCutoff = (now: Date): Date => new Date(now.getTime() - NO_REPLY_DAYS * DAY_MS);
