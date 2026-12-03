import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { RefreshTitleWordWeights } from '../application/refresh-title-word-weights.js';
import { KyselyTitleWordWeights } from '../infrastructure/kysely-title-word-weights.js';
import { ShortlistWorker } from './shortlist.worker.js';

// A file of its own: the worker never loads the HTTP controller or the shared schemas it imports.
/** The worker side: the daily title-word weights. JOB_QUEUE comes from the global JobQueueModule. */
@Module({
  providers: [
    {
      provide: RefreshTitleWordWeights,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new RefreshTitleWordWeights(new KyselyTitleWordWeights(db), systemClock),
    },
    ShortlistWorker,
  ],
})
export class ShortlistWorkerModule {}
