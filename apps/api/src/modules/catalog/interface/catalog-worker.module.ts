import { type DynamicModule, Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import { AiTagPosting } from '../application/ai-tag-posting.js';
import { AiTagger } from '../application/ai-tagger/ai-tagger.js';
import { EnqueueDailyFetch } from '../application/daily-fetch.js';
import { FetchBoard } from '../application/fetch-board.js';
import type { HttpClient } from '../application/ports/board-source.js';
import type { TagModel } from '../application/ports/tag-model.js';
import { ClaudeCliTagModel } from '../infrastructure/ai/claude-cli-tag-model.js';
import { boardSources } from '../infrastructure/board-sources.js';
import { FetchHttpClient } from '../infrastructure/http/fetch-http-client.js';
import { JobQueueAiTagQueue } from '../infrastructure/job-queue-ai-tag-queue.js';
import { JobQueueFetchQueue } from '../infrastructure/job-queue-fetch-queue.js';
import { KyselyCatalogStore } from '../infrastructure/kysely-catalog-store.js';
import { KyselySpendLedger } from '../infrastructure/kysely-spend-ledger.js';
import type { CatalogConfig } from './catalog.config.js';
import { CATALOG_CONFIG, CatalogWorker } from './catalog.worker.js';

/** The job boards' HTTP client: paced per host, honest user agent (FetchHttpClient). */
export const CATALOG_HTTP_CLIENT = Symbol('CATALOG_HTTP_CLIENT');
/** The catalog's model (ADR 012): Claude Haiku through the Claude Code CLI. Tests replace it. */
export const CATALOG_TAG_MODEL = Symbol('CATALOG_TAG_MODEL');

/** The AI tagger, or null when it is off: then nothing is queued for it and no handler runs. */
const aiTaggerFor = (config: CatalogConfig, model: TagModel): AiTagger | null =>
  config.ai.tagger === 'off' ? null : new AiTagger(model);

/**
 * The worker side of the catalog: the daily fetch, and the AI tagger behind it when it is on.
 * Wiring only; the use cases are plain classes. JOB_QUEUE comes from the global JobQueueModule the
 * worker already imports.
 */
@Module({})
export class CatalogWorkerModule {
  static forRoot(config: CatalogConfig): DynamicModule {
    return {
      module: CatalogWorkerModule,
      providers: [
        { provide: CATALOG_CONFIG, useValue: config },
        { provide: CATALOG_HTTP_CLIENT, useFactory: (): HttpClient => new FetchHttpClient() },
        {
          provide: CATALOG_TAG_MODEL,
          useFactory: (): TagModel =>
            new ClaudeCliTagModel(
              config.ai.tagger === 'off' ? {} : { timeoutMs: config.ai.timeoutMs },
            ),
        },
        {
          provide: KyselyCatalogStore,
          inject: [DATABASE, JOB_QUEUE],
          useFactory: (db: Database, queue: JobQueue) =>
            config.ai.tagger === 'off'
              ? new KyselyCatalogStore(db)
              : new KyselyCatalogStore(db, (on) => new JobQueueAiTagQueue(queue, on)),
        },
        {
          provide: FetchBoard,
          inject: [KyselyCatalogStore, CATALOG_HTTP_CLIENT, CATALOG_TAG_MODEL],
          useFactory: (store: KyselyCatalogStore, http: HttpClient, model: TagModel) =>
            new FetchBoard({
              store,
              sources: boardSources,
              http,
              clock: systemClock,
              aiTaggerVersion: aiTaggerFor(config, model)?.version ?? null,
            }),
        },
        {
          provide: AiTagPosting,
          inject: [KyselyCatalogStore, DATABASE, CATALOG_TAG_MODEL],
          useFactory: (store: KyselyCatalogStore, db: Database, model: TagModel) => {
            const tagger = aiTaggerFor(config, model);
            if (tagger === null || config.ai.tagger === 'off') return null;
            return new AiTagPosting({
              store,
              tagger,
              ledger: new KyselySpendLedger(db),
              clock: systemClock,
              capUsd: config.ai.dailyUsd,
            });
          },
        },
        {
          provide: EnqueueDailyFetch,
          inject: [KyselyCatalogStore, JOB_QUEUE],
          useFactory: (store: KyselyCatalogStore, queue: JobQueue) =>
            new EnqueueDailyFetch(store.boards, new JobQueueFetchQueue(queue)),
        },
        CatalogWorker,
      ],
    };
  }
}
