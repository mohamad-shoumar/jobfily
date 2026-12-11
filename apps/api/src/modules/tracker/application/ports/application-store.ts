import type { Arrangement } from '../../../catalog/domain/taxonomy.js';
import type { AutofillRun } from '../../domain/autofill-run.js';
import type { Card } from '../../domain/card.js';
import type { Stage } from '../../domain/vocabulary.js';

/** A card with its job and the last Autofill of its form. */
export interface StoredApplication extends Card {
  jobId: string;
  title: string;
  company: string;
  /** The lead posting's link, as on the shortlist; null once no posting is open. */
  url: string | null;
  jobStatus: 'open' | 'closed';
  arrangement: Arrangement | null;
  /** ISO codes; ["*"] means open to anywhere; [] not stated. */
  countries: string[];
  autofill: AutofillRun | null;
  /** How many answers are kept for this job only; their text is read with the autofill context. */
  keptAnswers: number;
}

/** Where a job stands on the user's tracker. */
export type Standing = Pick<StoredApplication, 'stage' | 'keptAnswers'>;

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface ApplicationStore {
  /**
   * Adds the job as a saved card. A job that already has one keeps it as it is; a job the user hid
   * is never added, not even when it is being hidden at the same moment. `too_many`: the user has
   * `max` cards, and this would be one more.
   */
  save(
    userId: string,
    jobId: string,
    at: Date,
    max: number,
  ): Promise<'saved' | 'hidden' | 'too_many' | 'not_found'>;
  /**
   * Holds the card and writes what `update` makes of it; null writes nothing. False when the user
   * has no card for the job.
   */
  change(userId: string, jobId: string, update: (current: Card) => Card | null): Promise<boolean>;
  /**
   * Removes the card, its answers and its Autofill run; with `onlyIn`, only a card in that stage.
   * False when there is none to remove.
   */
  remove(userId: string, jobId: string, onlyIn?: Stage): Promise<boolean>;
  find(userId: string, jobId: string): Promise<StoredApplication | null>;
  /** Every card on the board, the last changed first. A hidden job's saved card is not on it. */
  list(userId: string): Promise<StoredApplication[]>;
  /** Some of them, in the same order. */
  page(
    userId: string,
    page: { stage?: Stage; limit: number; offset: number },
  ): Promise<StoredApplication[]>;
  /** How many cards the board has in each stage that has one. */
  counts(userId: string): Promise<Partial<Record<Stage, number>>>;
  /** Each of these jobs that has a card. */
  standingOf(userId: string, jobIds: string[]): Promise<Map<string, Standing>>;
}
