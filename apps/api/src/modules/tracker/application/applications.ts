import type { Clock } from '../../../shared/clock.js';
import { jobIdOf } from '../../shortlist/domain/hidden-jobs.js';
import { shownRun } from '../domain/autofill-run.js';
import { type Move, moveCard } from '../domain/card.js';
import type { Stage } from '../domain/vocabulary.js';
import type { ApplicationStore, StoredApplication } from './ports/application-store.js';

/**
 * The tracker's use cases, for the web api and for the other contexts that save or move cards. Each
 * takes the signed-in user's id first and touches only that user's cards (data rule 7). A job id is
 * text from outside: one that is no job id is not found.
 */

/** A card as it is shown now: an Autofill gone silent reads as timed out. */
const shown = (application: StoredApplication, now: Date): StoredApplication => ({
  ...application,
  autofill: application.autofill && shownRun(application.autofill, now),
});

export class ListApplications {
  constructor(
    private readonly store: ApplicationStore,
    private readonly clock: Clock,
  ) {}

  /** Every card, the last changed first. */
  async execute(userId: string): Promise<StoredApplication[]> {
    const now = this.clock.now();
    return (await this.store.list(userId)).map((a) => shown(a, now));
  }
}

export class GetApplication {
  constructor(
    private readonly store: ApplicationStore,
    private readonly clock: Clock,
  ) {}

  /** The user's card for the job; null when they have none. */
  async execute(userId: string, jobIdText: string): Promise<StoredApplication | null> {
    const jobId = jobIdOf(jobIdText);
    const found = jobId === null ? null : await this.store.find(userId, jobId);
    return found && shown(found, this.clock.now());
  }
}

/** Puts a job on the tracker as Saved. One already there keeps its stage; one the user hid is refused. */
export class SaveApplication {
  constructor(
    private readonly store: ApplicationStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    jobIdText: string,
  ): Promise<
    { kind: 'saved'; application: StoredApplication } | { kind: 'hidden' } | { kind: 'not_found' }
  > {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return { kind: 'not_found' };
    const now = this.clock.now();
    const saved = await this.store.save(userId, jobId, now);
    if (saved !== 'saved') return { kind: saved };
    const application = await this.store.find(userId, jobId);
    return application
      ? { kind: 'saved', application: shown(application, now) }
      : { kind: 'not_found' };
  }
}

/** Moves a card by the rules of `moveCard`; `appliedHow` says who learned that the user applied. */
export class MoveApplication {
  constructor(
    private readonly store: ApplicationStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    jobIdText: string,
    move: Move,
  ): Promise<{ kind: 'moved'; application: StoredApplication } | { kind: 'not_found' }> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return { kind: 'not_found' };
    const now = this.clock.now();
    if (!(await this.store.change(userId, jobId, (card) => moveCard(card, move, now))))
      return { kind: 'not_found' };
    const application = await this.store.find(userId, jobId);
    return application
      ? { kind: 'moved', application: shown(application, now) }
      : { kind: 'not_found' };
  }
}

/**
 * Removes a card with the answers kept for its job and its Autofill run. `onlyIn` is the stage the
 * user saw it in: a card that has moved since (the extension marked it applied) is kept, `moved`.
 */
export class RemoveApplication {
  constructor(private readonly store: ApplicationStore) {}

  async execute(
    userId: string,
    jobIdText: string,
    onlyIn?: Stage,
  ): Promise<'removed' | 'moved' | 'not_found'> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return 'not_found';
    if (await this.store.remove(userId, jobId, onlyIn)) return 'removed';
    const left = onlyIn !== undefined && (await this.store.stagesOf(userId, [jobId])).size > 0;
    return left ? 'moved' : 'not_found';
  }
}

/** Where each of these jobs stands; a job with no card is left out. The shortlist shows it on its rows. */
export class StagesOfJobs {
  constructor(private readonly store: ApplicationStore) {}

  execute(userId: string, jobIds: string[]): Promise<Map<string, Stage>> {
    return this.store.stagesOf(userId, jobIds);
  }
}
