import { MAX_APPLICATIONS } from '@jobfily/shared';
import type { Clock } from '../../../shared/clock.js';
import { jobIdOf } from '../../shortlist/domain/hidden-jobs.js';
import { markApplied } from '../domain/mark-applied.js';
import type { AppliedHow } from '../domain/vocabulary.js';
import type { ApplicationStore } from './ports/application-store.js';

/**
 * Records that the user applied, learned from something other than their own click. A job not on the
 * tracker is saved first; a hidden one is refused; a card in a later stage stays there.
 */
export class MarkApplied {
  constructor(
    private readonly store: ApplicationStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    jobIdText: string,
    how: AppliedHow,
  ): Promise<'done' | 'hidden' | 'too_many' | 'not_found'> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return 'not_found';
    const now = this.clock.now();
    const saved = await this.store.save(userId, jobId, now, MAX_APPLICATIONS);
    if (saved !== 'saved') return saved;
    const there = await this.store.change(userId, jobId, (card) => markApplied(card, how, now));
    return there ? 'done' : 'not_found';
  }
}
