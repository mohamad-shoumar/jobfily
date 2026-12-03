import { type DynamicModule, Module, type Provider } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { CheckHealth } from '../application/check-health.js';
import type { JobQueue } from '../application/job-queue.js';
import { SendPing } from '../application/ping.js';
import { KyselyDatabaseProbe } from '../infrastructure/kysely-database-probe.js';
import { KyselyPingAnswers } from '../infrastructure/kysely-ping-answers.js';
import { HealthController } from './health.controller.js';
import { JOB_QUEUE, JobQueueModule } from './job-queue.module.js';
import type { PlatformConfig } from './platform.config.js';
import { QueueController } from './queue.controller.js';

/**
 * The api's side of platform; the worker's is platform-worker.module.ts, so the worker never imports
 * these controllers. Wiring only. Use cases are plain classes; these modules are the one place that
 * knows which adapter fills which port.
 */

const API_PROVIDERS: Provider[] = [
  {
    provide: CheckHealth,
    inject: [DATABASE],
    useFactory: (db: Database) =>
      new CheckHealth(new KyselyDatabaseProbe(db), new KyselyPingAnswers(db)),
  },
  {
    provide: SendPing,
    inject: [JOB_QUEUE],
    useFactory: (queue: JobQueue) => new SendPing(queue),
  },
];

/** The api side: GET /health, and POST /queue/ping when the ping route is on. */
@Module({})
export class PlatformModule {
  static forRoot(platform: PlatformConfig): DynamicModule {
    return {
      module: PlatformModule,
      imports: [JobQueueModule.forRole('api', platform)],
      controllers: platform.pingRoute ? [HealthController, QueueController] : [HealthController],
      providers: API_PROVIDERS,
    };
  }
}
