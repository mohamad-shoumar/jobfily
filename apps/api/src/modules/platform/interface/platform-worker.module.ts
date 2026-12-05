import { type DynamicModule, Module, type Provider } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { DeleteExpiredRows } from '../application/delete-expired-rows.js';
import { AnswerPing } from '../application/ping.js';
import { KyselyExpiredRows } from '../infrastructure/kysely-expired-rows.js';
import { KyselyPingAnswers } from '../infrastructure/kysely-ping-answers.js';
import { ExpiredRowsWorker } from './expired-rows.worker.js';
import { JobQueueModule } from './job-queue.module.js';
import { PingWorker } from './ping.worker.js';
import type { PlatformConfig } from './platform.config.js';

/**
 * The worker's side of platform, in a file of its own so the worker never imports the api's HTTP
 * controllers (platform.module.ts holds the api's side).
 */
const WORKER_PROVIDERS: Provider[] = [
  {
    provide: AnswerPing,
    inject: [DATABASE],
    useFactory: (db: Database) => new AnswerPing(new KyselyPingAnswers(db), systemClock),
  },
  PingWorker,
  {
    provide: DeleteExpiredRows,
    inject: [DATABASE],
    useFactory: (db: Database) => new DeleteExpiredRows(new KyselyExpiredRows(db), systemClock),
  },
  ExpiredRowsWorker,
];

/** The worker side: answers ping jobs, and deletes expired rows daily. */
@Module({})
export class PlatformWorkerModule {
  static forRoot(platform: PlatformConfig): DynamicModule {
    return {
      module: PlatformWorkerModule,
      imports: [JobQueueModule.forRole('worker', platform)],
      providers: WORKER_PROVIDERS,
    };
  }
}
