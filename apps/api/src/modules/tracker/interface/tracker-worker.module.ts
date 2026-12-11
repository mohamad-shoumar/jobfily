import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { CloseNoReply } from '../application/close-no-reply.js';
import { KyselyNoReplyCards } from '../infrastructure/kysely-no-reply-cards.js';
import { TrackerWorker } from './tracker.worker.js';

// A file of its own: the worker never loads the api's HTTP controllers (tracker.module.ts).
/** The worker side: the daily close. JOB_QUEUE comes from the global JobQueueModule. */
@Module({
  providers: [
    {
      provide: CloseNoReply,
      inject: [DATABASE],
      useFactory: (db: Database) => new CloseNoReply(new KyselyNoReplyCards(db), systemClock),
    },
    TrackerWorker,
  ],
})
export class TrackerWorkerModule {}
