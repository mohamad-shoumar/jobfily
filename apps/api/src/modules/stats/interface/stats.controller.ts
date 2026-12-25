import { Controller, Get, Inject, UseGuards } from '@nestjs/common';
import { OwnerStatsResponse } from '@jobfily/shared';
import { OwnerGuard } from '../../identity/interface/guards.js';
import { GetSiteStats } from '../application/get-site-stats.js';

/**
 * GET /owner/stats: the whole site's counts, for the owners (OWNER_EMAILS) only. Anyone else gets
 * the 404 of a path that does not exist (OwnerGuard). The answer is parsed strictly before it goes
 * out, so a field that is not a count can never reach the page.
 */
@Controller('owner')
@UseGuards(OwnerGuard)
export class StatsController {
  constructor(@Inject(GetSiteStats) private readonly getStats: GetSiteStats) {}

  @Get('stats')
  async stats(): Promise<OwnerStatsResponse> {
    return OwnerStatsResponse.parse(await this.getStats.execute());
  }
}
