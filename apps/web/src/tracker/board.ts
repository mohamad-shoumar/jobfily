import {
  type Application,
  APPLICATION_STAGES,
  type ApplicationStage,
  type ClosedReason,
  type MoveApplication,
  NO_REPLY_DAYS,
} from '@jobfily/shared';
import { formatMoment } from '../shortlist/format';

/** The tracker's board: its columns, and what a card says in words. */

export const STAGE_NAMES: Record<ApplicationStage, string> = {
  saved: 'Saved',
  applied: 'Applied',
  interviewing: 'Interviewing',
  offer: 'Offer',
  rejected: 'Rejected',
  closed: 'Closed',
};

const REASONS: Record<ClosedReason, string> = {
  no_reply: `No reply in ${NO_REPLY_DAYS} days`,
  job_closed: 'The job closed',
  not_interested: 'Not interested',
};

export interface Column {
  stage: ApplicationStage;
  name: string;
  cards: Application[];
}

/** One column per stage, its cards the last changed first. */
export function columnsOf(applications: Application[]): Column[] {
  const newest = [...applications].sort((a, b) => b.stageChangedAt.localeCompare(a.stageChangedAt));
  return APPLICATION_STAGES.map((stage) => ({
    stage,
    name: STAGE_NAMES[stage],
    cards: newest.filter((a) => a.stage === stage),
  }));
}

/** Where a card in this stage can go. Closing by hand means you are not interested any more. */
export const moveChoices = (from: ApplicationStage) =>
  APPLICATION_STAGES.filter((stage) => stage !== from).map((stage) => ({
    stage,
    label: stage === 'closed' ? 'Closed (not interested)' : STAGE_NAMES[stage],
  }));

/** "3 Dec", with the year only when it is not this one. */
function shortDay(value: string, now: Date): string {
  return formatMoment(value).replace(` ${now.getFullYear()}`, '');
}

/** "Applied 3 Dec", or "Saved 1 Dec" when no applied date is known. */
export const dateLine = (a: Application, now: Date): string =>
  a.appliedAt === null
    ? `Saved ${shortDay(a.savedAt, now)}`
    : `Applied ${shortDay(a.appliedAt, now)}`;

/** Why the card is closed, or that a job still only saved is gone; null when there is neither to say. */
export function reasonLine(a: Application): string | null {
  if (a.closedReason !== null) return REASONS[a.closedReason];
  return a.stage === 'saved' && a.jobStatus === 'closed' ? 'No longer open' : null;
}

/** The card as the api will answer a move by hand (its rules: the tracker's `moveCard`). */
export function optimisticMove(
  a: Application,
  { stage, closedReason = 'not_interested' }: MoveApplication,
  now: Date,
): Application {
  const at = now.toISOString();
  // Back in Saved, it was not applied to after all.
  const before = stage === 'saved' ? { appliedAt: null, appliedHow: null } : a;
  const first = stage === 'applied' && a.appliedAt === null;
  return {
    ...a,
    stage,
    closedReason: stage === 'closed' ? closedReason : null,
    appliedAt: first ? at : before.appliedAt,
    appliedHow: first ? 'by_hand' : before.appliedHow,
    stageChangedAt: at,
  };
}
