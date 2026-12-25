import { type DynamicModule, Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { ListJobAnswers } from '../../autofill/application/answers.js';
import { SaveFormAnswers } from '../../autofill/application/fill.js';
import { GetFormCategories } from '../../autofill/application/form-categories.js';
import { GetFormQuestions } from '../../autofill/application/form-questions.js';
import { AutofillModule } from '../../autofill/interface/autofill.module.js';
import { GetResumeText } from '../../profile/application/resume-text.js';
import { GetWorkHistory, SaveWorkHistory } from '../../profile/application/work-history.js';
import { ProfileModule } from '../../profile/interface/profile.module.js';
import { GetJob } from '../../shortlist/application/get-job.js';
import {
  GetMyShortlist,
  GetSavedFilters,
  HideJob,
  SaveFilters,
  UnhideJob,
} from '../../shortlist/application/my-shortlist.js';
import { ShortlistModule } from '../../shortlist/interface/shortlist.module.js';
import {
  GetApplication,
  PageApplications,
  MoveApplication,
  SaveApplication,
} from '../../tracker/application/applications.js';
import { TrackerModule } from '../../tracker/interface/tracker.module.js';
import { RegisterClient, ResolveClient } from '../application/clients.js';
import { DisconnectConnection, ListConnections } from '../application/connections.js';
import {
  AnswerConsent,
  AuthenticateBearer,
  CountConnectionRequest,
  GetConsent,
  IssueTokens,
  RevokeToken,
  StartAuthorization,
} from '../application/oauth.js';
import type { AuthorizationStore } from '../application/ports/authorization-store.js';
import type { ClientMetadataFetcher, McpClients } from '../application/ports/mcp-clients.js';
import { type McpEndpoints, mcpEndpoints } from '../domain/resource.js';
import { HttpsMetadataFetcher } from '../infrastructure/https-metadata-fetcher.js';
import { KyselyAuthorizationStore } from '../infrastructure/kysely-authorization-store.js';
import { KyselyConnections } from '../infrastructure/kysely-connections.js';
import { KyselyMcpClients } from '../infrastructure/kysely-mcp-clients.js';
import { ConnectionsController } from './connections.controller.js';
import { McpController } from './mcp.controller.js';
import type { ToolServices } from './mcp-tools.js';
import {
  MCP_AUTHORIZATION_STORE,
  MCP_CLIENTS,
  MCP_ENDPOINTS,
  MCP_METADATA_FETCHER,
  MCP_TOOL_SERVICES,
} from './mcp.tokens.js';
import { OAuthController } from './oauth.controller.js';
import { WellKnownController } from './well-known.controller.js';

/** What a test may put in place of an outside service. Production passes nothing. */
export interface McpOverrides {
  /** The clients' web sites, which serve their metadata documents. */
  metadataFetcher?: ClientMetadataFetcher;
}

/**
 * Wiring only (ADR 014): the MCP server at /mcp and its authorization server at /oauth and
 * /.well-known, in the api process only. Every URL comes from the app's origin (PUBLIC_BASE_URL).
 * The tools call the other contexts' own use cases, which their modules export.
 */
@Module({})
export class McpModule {
  static forRoot(appOrigin: string, overrides: McpOverrides = {}): DynamicModule {
    const endpoints = mcpEndpoints(appOrigin);
    return {
      module: McpModule,
      imports: [ShortlistModule, TrackerModule, ProfileModule, AutofillModule],
      controllers: [WellKnownController, OAuthController, ConnectionsController, McpController],
      providers: [
        { provide: MCP_ENDPOINTS, useValue: endpoints },
        {
          provide: MCP_AUTHORIZATION_STORE,
          inject: [DATABASE],
          useFactory: (db: Database) => new KyselyAuthorizationStore(db),
        },
        {
          provide: MCP_CLIENTS,
          inject: [DATABASE],
          useFactory: (db: Database) => new KyselyMcpClients(db),
        },
        {
          provide: MCP_METADATA_FETCHER,
          useFactory: () => overrides.metadataFetcher ?? new HttpsMetadataFetcher(),
        },
        {
          provide: ResolveClient,
          inject: [MCP_CLIENTS, MCP_METADATA_FETCHER],
          useFactory: (clients: McpClients, fetcher: ClientMetadataFetcher) =>
            new ResolveClient(clients, fetcher, systemClock),
        },
        {
          provide: RegisterClient,
          inject: [MCP_CLIENTS, MCP_AUTHORIZATION_STORE],
          useFactory: (clients: McpClients, store: AuthorizationStore) =>
            new RegisterClient(clients, store, systemClock),
        },
        {
          provide: StartAuthorization,
          inject: [ResolveClient, MCP_AUTHORIZATION_STORE, MCP_ENDPOINTS],
          useFactory: (resolve: ResolveClient, store: AuthorizationStore, e: McpEndpoints) =>
            new StartAuthorization(resolve, store, e, systemClock),
        },
        {
          provide: GetConsent,
          inject: [MCP_AUTHORIZATION_STORE, MCP_CLIENTS],
          useFactory: (store: AuthorizationStore, clients: McpClients) =>
            new GetConsent(store, clients, systemClock),
        },
        {
          provide: AnswerConsent,
          inject: [MCP_AUTHORIZATION_STORE, MCP_ENDPOINTS],
          useFactory: (store: AuthorizationStore, e: McpEndpoints) =>
            new AnswerConsent(store, e.issuer, systemClock),
        },
        {
          provide: IssueTokens,
          inject: [MCP_AUTHORIZATION_STORE],
          useFactory: (store: AuthorizationStore) => new IssueTokens(store, systemClock),
        },
        {
          provide: RevokeToken,
          inject: [MCP_AUTHORIZATION_STORE],
          useFactory: (store: AuthorizationStore) => new RevokeToken(store, systemClock),
        },
        {
          provide: AuthenticateBearer,
          inject: [MCP_AUTHORIZATION_STORE, MCP_ENDPOINTS],
          useFactory: (store: AuthorizationStore, e: McpEndpoints) =>
            new AuthenticateBearer(store, e.resource, systemClock),
        },
        {
          provide: CountConnectionRequest,
          inject: [MCP_AUTHORIZATION_STORE],
          useFactory: (store: AuthorizationStore) => new CountConnectionRequest(store, systemClock),
        },
        {
          provide: ListConnections,
          inject: [DATABASE],
          useFactory: (db: Database) => new ListConnections(new KyselyConnections(db), systemClock),
        },
        {
          provide: DisconnectConnection,
          inject: [DATABASE],
          useFactory: (db: Database) =>
            new DisconnectConnection(new KyselyConnections(db), systemClock),
        },
        {
          provide: MCP_TOOL_SERVICES,
          inject: [
            GetMyShortlist,
            GetJob,
            GetSavedFilters,
            SaveFilters,
            HideJob,
            UnhideJob,
            PageApplications,
            GetApplication,
            SaveApplication,
            MoveApplication,
            GetResumeText,
            GetWorkHistory,
            SaveWorkHistory,
            GetFormQuestions,
            ListJobAnswers,
            SaveFormAnswers,
            GetFormCategories,
          ],
          useFactory: (
            getMyShortlist: GetMyShortlist,
            getJob: GetJob,
            getSavedFilters: GetSavedFilters,
            saveFilters: SaveFilters,
            hideJob: HideJob,
            unhideJob: UnhideJob,
            pageApplications: PageApplications,
            getApplication: GetApplication,
            saveApplication: SaveApplication,
            moveApplication: MoveApplication,
            getResumeText: GetResumeText,
            getWorkHistory: GetWorkHistory,
            saveWorkHistory: SaveWorkHistory,
            getFormQuestions: GetFormQuestions,
            listJobAnswers: ListJobAnswers,
            saveFormAnswers: SaveFormAnswers,
            getFormCategories: GetFormCategories,
          ): ToolServices => ({
            getMyShortlist,
            getJob,
            getSavedFilters,
            saveFilters,
            hideJob,
            unhideJob,
            pageApplications,
            getApplication,
            saveApplication,
            moveApplication,
            getResumeText,
            getWorkHistory,
            saveWorkHistory,
            getFormQuestions,
            listJobAnswers,
            saveFormAnswers,
            getFormCategories,
          }),
        },
      ],
    };
  }
}
