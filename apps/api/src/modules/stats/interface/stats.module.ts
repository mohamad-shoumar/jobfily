import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { GetSiteStats } from '../application/get-site-stats.js';
import { KyselySiteCounts } from '../infrastructure/kysely-site-counts.js';
import { StatsController } from './stats.controller.js';

/**
 * Wiring only: GET /owner/stats (OwnerGuard comes from the global identity module). The api process
 * only.
 */
@Module({
  controllers: [StatsController],
  providers: [
    {
      provide: GetSiteStats,
      inject: [DATABASE],
      useFactory: (db: Database) => new GetSiteStats(new KyselySiteCounts(db), systemClock),
    },
  ],
})
export class StatsModule {}
