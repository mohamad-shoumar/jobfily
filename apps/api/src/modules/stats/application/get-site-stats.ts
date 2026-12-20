import type { Clock } from '../../../shared/clock.js';
import { siteStats, type SiteStats } from '../domain/site-stats.js';
import type { SiteCountsReader } from './ports/site-counts.js';

/** The site's counts for its owner. Who may ask is checked before (identity's OwnerGuard). */
export class GetSiteStats {
  constructor(
    private readonly counts: SiteCountsReader,
    private readonly clock: Clock,
  ) {}

  async execute(): Promise<SiteStats> {
    const now = this.clock.now();
    return siteStats(await this.counts.read(now), now);
  }
}
