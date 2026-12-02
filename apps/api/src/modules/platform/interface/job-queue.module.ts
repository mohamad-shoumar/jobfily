import {
  type DynamicModule,
  Inject,
  Logger,
  Module,
  type OnApplicationShutdown,
  type OnModuleDestroy,
} from '@nestjs/common';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/config.js';
import { PgBossJobQueue } from '../infrastructure/pg-boss-job-queue.js';
import type { PlatformConfig } from './platform.config.js';

export const JOB_QUEUE = Symbol('JOB_QUEUE');
const QUEUE_ROLE = Symbol('QUEUE_ROLE');

/**
 * The pg-boss queue for one process. `worker` also runs pg-boss maintenance; the api only sends.
 * Global: one queue per process, which every context's module injects as JOB_QUEUE. A context's
 * queues are created when it first sends to, works on or schedules them; this module lists none.
 */
@Module({})
export class JobQueueModule implements OnModuleDestroy, OnApplicationShutdown {
  constructor(
    @Inject(JOB_QUEUE) private readonly queue: PgBossJobQueue,
    @Inject(QUEUE_ROLE) private readonly role: 'api' | 'worker',
  ) {}

  static forRole(role: 'api' | 'worker', platform: PlatformConfig): DynamicModule {
    const logger = new Logger(`JobQueue:${role}`);
    return {
      module: JobQueueModule,
      global: true,
      providers: [
        { provide: QUEUE_ROLE, useValue: role },
        {
          provide: JOB_QUEUE,
          inject: [APP_CONFIG],
          useFactory: (config: AppConfig) =>
            new PgBossJobQueue({
              databaseUrl: config.databaseUrl,
              role,
              poolSize: role === 'worker' ? 3 : 2,
              queue: platform.queue,
              onError: (error) => logger.error(error.message),
            }),
        },
      ],
      exports: [JOB_QUEUE],
    };
  }

  /**
   * Nest closes in this order: onModuleDestroy, beforeApplicationShutdown, the HTTP server, then
   * onApplicationShutdown. The api stops its queue last, after the HTTP server has stopped taking
   * requests and finished the ones in flight, so a request during a deploy can still queue its job.
   * The api runs no handlers and pg-boss has its own pool, so the database pool's order does not matter.
   */
  async onApplicationShutdown(): Promise<void> {
    if (this.role === 'api') await this.queue.stop();
  }

  /**
   * The worker has no HTTP server. It stops first, before the database pool closes
   * (onApplicationShutdown), so a running handler finishes with its connection.
   */
  async onModuleDestroy(): Promise<void> {
    if (this.role === 'worker') await this.queue.stop();
  }
}
