import { type DynamicModule, Module } from '@nestjs/common';
import type { AppConfig } from './config/config.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { CatalogWorkerModule } from './modules/catalog/interface/catalog-worker.module.js';
import {
  type CatalogConfig,
  loadCatalogConfig,
} from './modules/catalog/interface/catalog.config.js';
import type { PlatformConfig } from './modules/platform/interface/platform.config.js';
import { PlatformWorkerModule } from './modules/platform/interface/platform-worker.module.js';
import { ShortlistWorkerModule } from './modules/shortlist/interface/shortlist-worker.module.js';
import { TrackerWorkerModule } from './modules/tracker/interface/tracker-worker.module.js';

/** The background process: same codebase, no HTTP server (ADR 001). Runs the queue handlers. */
@Module({})
export class WorkerModule {
  static forRoot(
    config: AppConfig,
    platform: PlatformConfig,
    catalog: CatalogConfig = loadCatalogConfig({}),
  ): DynamicModule {
    return {
      module: WorkerModule,
      imports: [
        ConfigModule.forRoot(config),
        DatabaseModule,
        PlatformWorkerModule.forRoot(platform),
        CatalogWorkerModule.forRoot(catalog),
        ShortlistWorkerModule,
        TrackerWorkerModule,
      ],
    };
  }
}
