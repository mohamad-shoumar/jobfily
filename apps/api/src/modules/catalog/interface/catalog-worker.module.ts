import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import { EnqueueDailyFetch } from '../application/daily-fetch.js';
import { FetchBoard } from '../application/fetch-board.js';
import type { HttpClient } from '../application/ports/board-source.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { FetchHttpClient } from '../infrastructure/http/fetch-http-client.js';
import { JobQueueFetchQueue } from '../infrastructure/job-queue-fetch-queue.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { CatalogWorker } from './catalog.worker.js';

/** The job boards' HTTP client: paced per host, honest user agent (FetchHttpClient). */
export const CATALOG_HTTP_CLIENT = Symbol('CATALOG_HTTP_CLIENT');

/**
 * The worker side of the catalog: the daily fetch. Wiring only; the use cases are plain classes.
 * JOB_QUEUE comes from the global JobQueueModule the worker already imports.
 */
@Module({
  providers: [
    { provide: CATALOG_HTTP_CLIENT, useFactory: (): HttpClient => new FetchHttpClient() },
    {
      provide: KyselyCatalogStore,
      inject: [DATABASE],
      useFactory: (db: Database) => new KyselyCatalogStore(db),
    },
    {
      provide: FetchBoard,
      inject: [KyselyCatalogStore, CATALOG_HTTP_CLIENT],
      useFactory: (store: KyselyCatalogStore, http: HttpClient) =>
        new FetchBoard({
          store,
          sources: boardSources,
          http,
          clock: systemClock,
          aiTaggerVersion: null,
        }),
    },
    {
      provide: EnqueueDailyFetch,
      inject: [KyselyCatalogStore, JOB_QUEUE],
      useFactory: (store: KyselyCatalogStore, queue: JobQueue) =>
        new EnqueueDailyFetch(store.boards, new JobQueueFetchQueue(queue)),
    },
    CatalogWorker,
  ],
})
export class CatalogWorkerModule {}
