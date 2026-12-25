import { type DynamicModule, Module } from '@nestjs/common';
import type { AppConfig } from './config/config.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './database/database.module.js';
import { AutofillModule } from './modules/autofill/interface/autofill.module.js';
import type { IdentityConfig } from './modules/identity/interface/identity.config.js';
import {
  IdentityModule,
  type IdentityOverrides,
} from './modules/identity/interface/identity.module.js';
import type { PlatformConfig } from './modules/platform/interface/platform.config.js';
import { McpModule, type McpOverrides } from './modules/mcp/interface/mcp.module.js';
import { PlacesModule } from './modules/places/interface/places.module.js';
import { PlatformModule } from './modules/platform/interface/platform.module.js';
import { ProfileModule } from './modules/profile/interface/profile.module.js';
import { ShortlistModule } from './modules/shortlist/interface/shortlist.module.js';
import { StatsModule } from './modules/stats/interface/stats.module.js';
import { TrackerModule } from './modules/tracker/interface/tracker.module.js';

/** The HTTP process. */
@Module({})
export class ApiModule {
  static forRoot(
    config: AppConfig,
    platform: PlatformConfig,
    identity: IdentityConfig,
    identityOverrides: IdentityOverrides = {},
    mcpOverrides: McpOverrides = {},
  ): DynamicModule {
    return {
      module: ApiModule,
      imports: [
        ConfigModule.forRoot(config),
        DatabaseModule,
        PlatformModule.forRoot(platform),
        IdentityModule.forRoot(identity, identityOverrides),
        ShortlistModule,
        TrackerModule,
        ProfileModule,
        AutofillModule,
        PlacesModule,
        // The site owner's counts (OWNER_EMAILS): GET /owner/stats.
        StatsModule,
        // The MCP server and its authorization server: the api process only, never the worker.
        McpModule.forRoot(identity.appOrigin, mcpOverrides),
      ],
    };
  }
}
