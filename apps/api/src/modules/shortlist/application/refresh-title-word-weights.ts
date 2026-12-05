import type { Clock } from '../../../shared/clock.js';
import type { TitleWordWeights } from './ports/shortlist-catalog.js';

export const TITLE_WEIGHTS_QUEUE = 'shortlist.title-word-weights';
/**
 * Every day at 12:00 UTC, 10 hours after the daily fetch (02:00) starts: the weights are read from the
 * open jobs the fetch wrote, and the fetch drains its queue for hours (about 4.7 for a first load of
 * 12,000 boards, docs/deploy.md). Weighed mid-fetch, they would come from half of today's catalog.
 */
export const TITLE_WEIGHTS_CRON = '0 12 * * *';

/** Weighs every open title's words again, so the shortlist's "rarer words count more" follows the catalog. */
export class RefreshTitleWordWeights {
  constructor(
    private readonly weights: TitleWordWeights,
    private readonly clock: Clock,
  ) {}

  execute(): Promise<{ written: number; removed: number }> {
    return this.weights.refresh(this.clock.now());
  }
}
