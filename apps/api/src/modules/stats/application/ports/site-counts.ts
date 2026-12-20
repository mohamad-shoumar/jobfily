import type { SiteCounts } from '../../domain/site-stats.js';

/**
 * Port: the whole site's counts at a time. Across every user, so it returns counts only, never a
 * row of anyone's (data rule 7's exception for the owner's stats).
 */
export interface SiteCountsReader {
  read(now: Date): Promise<SiteCounts>;
}
