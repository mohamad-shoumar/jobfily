import type { Clock } from '../../../shared/clock.js';
import type { TitleWordWeights } from './ports/shortlist-catalog.js';

export const TITLE_WEIGHTS_QUEUE = 'shortlist.title-word-weights';
/** Every day at 06:00 UTC, after the daily fetch (02:00) has had time to run. */
export const TITLE_WEIGHTS_CRON = '0 6 * * *';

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
