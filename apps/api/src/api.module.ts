import { type DynamicModule, Module } from '@nestjs/common';
import type { AppConfig } from './config/config.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import type { PlatformConfig } from './modules/platform/interface/platform.config.js';
import { PlatformModule } from './modules/platform/interface/platform.module.js';
import { ShortlistModule } from './modules/shortlist/interface/shortlist.module.js';

/** The HTTP process. */
@Module({})
export class ApiModule {
  static forRoot(config: AppConfig, platform: PlatformConfig): DynamicModule {
    return {
      module: ApiModule,
      imports: [
        ConfigModule.forRoot(config),
        DatabaseModule,
        PlatformModule.forRoot(platform),
        ShortlistModule,
      ],
    };
  }
}
