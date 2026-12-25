import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { GetJob } from '../application/get-job.js';
import { GetShortlist } from '../application/get-shortlist.js';
import {
  GetMyShortlist,
  GetSavedFilters,
  HideJob,
  ListHiddenJobs,
  SaveFilters,
  UnhideJob,
} from '../application/my-shortlist.js';
import { StandingOfJobs } from '../../tracker/application/applications.js';
import { KyselyApplications } from '../../tracker/infrastructure/kysely-applications.js';
import { KyselyHiddenJobs } from '../infrastructure/kysely-hidden-jobs.js';
import { KyselyJobDetails } from '../infrastructure/kysely-job-details.js';
import { KyselySavedFilters } from '../infrastructure/kysely-saved-filters.js';
import { KyselyShortlist } from '../infrastructure/kysely-shortlist.js';
import { KyselyTitleWordWeights } from '../infrastructure/kysely-title-word-weights.js';
import { MyShortlistController } from './my-shortlist.controller.js';
import { ShortlistController } from './shortlist.controller.js';

/**
 * Wiring only: the api side. GET /shortlist (public, no user), and the signed-in user's /me/filters,
 * /me/shortlist and "not for me" (SessionGuard comes from the global identity module). The use cases
 * are exported: the MCP tools call the same ones (ADR 014).
 */
@Module({
  controllers: [ShortlistController, MyShortlistController],
  providers: [
    {
      provide: GetShortlist,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new GetShortlist(new KyselyShortlist(db), new KyselyTitleWordWeights(db), systemClock),
    },
    {
      provide: GetSavedFilters,
      inject: [DATABASE],
      useFactory: (db: Database) => new GetSavedFilters(new KyselySavedFilters(db)),
    },
    {
      provide: SaveFilters,
      inject: [DATABASE],
      useFactory: (db: Database) => new SaveFilters(new KyselySavedFilters(db), systemClock),
    },
    {
      provide: GetMyShortlist,
      inject: [DATABASE, GetShortlist],
      useFactory: (db: Database, shortlist: GetShortlist) =>
        new GetMyShortlist(new KyselySavedFilters(db), new KyselyHiddenJobs(db), shortlist),
    },
    {
      provide: HideJob,
      inject: [DATABASE],
      useFactory: (db: Database) => new HideJob(new KyselyHiddenJobs(db), systemClock),
    },
    {
      provide: UnhideJob,
      inject: [DATABASE],
      useFactory: (db: Database) => new UnhideJob(new KyselyHiddenJobs(db)),
    },
    {
      provide: ListHiddenJobs,
      inject: [DATABASE],
      useFactory: (db: Database) => new ListHiddenJobs(new KyselyHiddenJobs(db)),
    },
    {
      provide: StandingOfJobs,
      inject: [DATABASE],
      useFactory: (db: Database) => new StandingOfJobs(new KyselyApplications(db)),
    },
    {
      provide: GetJob,
      inject: [DATABASE],
      useFactory: (db: Database) => new GetJob(new KyselyJobDetails(db)),
    },
  ],
  exports: [GetMyShortlist, GetSavedFilters, SaveFilters, HideJob, UnhideJob, GetJob],
})
export class ShortlistModule {}
