import type { Arrangement } from '../../../catalog/domain/taxonomy.js';
import type { AutofillRun } from '../../domain/autofill-run.js';
import type { Card } from '../../domain/card.js';
import type { Stage } from '../../domain/vocabulary.js';

/** A card with its job, the last Autofill of its form and the answers kept for this job only. */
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
  /** By question. */
  answers: { question: string; answer: string; updatedAt: Date }[];
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface ApplicationStore {
  /**
   * Adds the job as a saved card. A job that already has one keeps it as it is; a job the user hid
   * is never added, not even when it is being hidden at the same moment.
   */
  save(userId: string, jobId: string, at: Date): Promise<'saved' | 'hidden' | 'not_found'>;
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
  /** Every card, the last changed first. */
  list(userId: string): Promise<StoredApplication[]>;
  /** The stage of each of these jobs that has a card. */
  stagesOf(userId: string, jobIds: string[]): Promise<Map<string, Stage>>;
}
