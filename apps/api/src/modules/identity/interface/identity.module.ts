import { type DynamicModule, Module, type Provider, type Type } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { DeleteAccount, GetAccount } from '../application/account.js';
import {
  EMAIL_LINK_TTL_MS,
  RequestEmailLink,
  SignInWithEmailLink,
} from '../application/email-sign-in.js';
import { FinishGoogleSignIn, StartGoogleSignIn } from '../application/google-sign-in.js';
import type { MailSender } from '../application/ports/mail-sender.js';
import type { OidcProvider } from '../application/ports/oidc-provider.js';
import type { SignInStore } from '../application/ports/sign-in-store.js';
import {
  ListSessions,
  LogOutEverywhere,
  ResolveSession,
  RevokeSession,
} from '../application/sessions.js';
import { KyselyConnections } from '../../mcp/infrastructure/kysely-connections.js';
import { sessionCookieName } from '../domain/cookies.js';
import { KyselyAccounts } from '../infrastructure/kysely-accounts.js';
import { KyselySessions } from '../infrastructure/kysely-sessions.js';
import { KyselySignInStore } from '../infrastructure/kysely-sign-in-store.js';
import { LogMailSender } from '../infrastructure/log-mail-sender.js';
import { ResendMailSender } from '../infrastructure/resend-mail-sender.js';
import {
  GOOGLE_ENDPOINTS,
  GoogleOidcProvider,
  type GoogleEndpoints,
} from '../infrastructure/google-oidc-provider.js';
import { AuthController } from './auth.controller.js';
import { GoogleController } from './google.controller.js';
import { OriginGuard, OwnerGuard, SessionGuard } from './guards.js';
import type { IdentityConfig } from './identity.config.js';
import {
  IDENTITY_SETTINGS,
  MAIL_SENDER,
  OIDC_PROVIDER,
  SIGN_IN_STORE,
  type IdentitySettings,
} from './identity.tokens.js';
import { MeController } from './me.controller.js';

/** What a test may put in place of an outside service. Production passes nothing. */
export interface IdentityOverrides {
  /** The mail provider. */
  mailSender?: MailSender;
  /** Google's endpoints and allowed hosts: a test points them at a local OpenID Connect server. */
  google?: GoogleEndpoints;
}

/** Wiring only: which adapter fills which port (copy of modules/platform/). */
@Module({})
export class IdentityModule {
  static forRoot(config: IdentityConfig, overrides: IdentityOverrides = {}): DynamicModule {
    const settings: IdentitySettings = {
      appOrigin: config.appOrigin,
      secureCookies: config.secureCookies,
      sessionCookie: sessionCookieName(config.secureCookies),
      googleEnabled: config.google !== null,
      owners: config.owners,
    };
    const providers: Provider[] = [
      { provide: IDENTITY_SETTINGS, useValue: settings },
      {
        provide: SIGN_IN_STORE,
        inject: [DATABASE],
        useFactory: (db: Database) => new KyselySignInStore(db),
      },
      {
        provide: MAIL_SENDER,
        useFactory: (): MailSender => {
          if (overrides.mailSender) return overrides.mailSender;
          const sender = config.mailSender;
          return sender.kind === 'resend'
            ? new ResendMailSender({
                apiKey: sender.apiKey,
                from: sender.from,
                validMinutes: EMAIL_LINK_TTL_MS / 60_000,
              })
            : new LogMailSender();
        },
      },
      {
        provide: RequestEmailLink,
        inject: [SIGN_IN_STORE, MAIL_SENDER],
        useFactory: (store: SignInStore, mail: MailSender) =>
          new RequestEmailLink(store, mail, systemClock, config.appOrigin),
      },
      {
        provide: SignInWithEmailLink,
        inject: [SIGN_IN_STORE],
        useFactory: (store: SignInStore) => new SignInWithEmailLink(store, systemClock),
      },
      {
        provide: ResolveSession,
        inject: [SIGN_IN_STORE],
        useFactory: (store: SignInStore) => new ResolveSession(store, systemClock),
      },
      {
        provide: ListSessions,
        inject: [DATABASE],
        useFactory: (db: Database) => new ListSessions(new KyselySessions(db), systemClock),
      },
      {
        provide: RevokeSession,
        inject: [DATABASE],
        useFactory: (db: Database) => new RevokeSession(new KyselySessions(db), systemClock),
      },
      {
        provide: LogOutEverywhere,
        inject: [DATABASE],
        useFactory: (db: Database) => {
          // The assistants connected over MCP are disconnected too (ADR 014).
          const connections = new KyselyConnections(db);
          return new LogOutEverywhere(
            new KyselySessions(db),
            {
              disconnectAll: (userId, at) => connections.revokeAll(userId, 'logout_everywhere', at),
            },
            systemClock,
          );
        },
      },
      {
        provide: GetAccount,
        inject: [DATABASE],
        useFactory: (db: Database) => new GetAccount(new KyselyAccounts(db)),
      },
      {
        provide: DeleteAccount,
        inject: [DATABASE],
        useFactory: (db: Database) => new DeleteAccount(new KyselyAccounts(db)),
      },
      OriginGuard,
      SessionGuard,
      OwnerGuard,
    ];
    const controllers: Type<unknown>[] = [AuthController, MeController];
    const google = config.google;
    if (google) {
      // Google redirects the browser to the web app's origin; its /api proxy reaches this route.
      const redirectUri = `${config.appOrigin}/api/auth/google/callback`;
      providers.push(
        {
          provide: OIDC_PROVIDER,
          useFactory: () =>
            new GoogleOidcProvider(
              google.clientId,
              google.clientSecret,
              overrides.google ?? GOOGLE_ENDPOINTS,
              systemClock,
            ),
        },
        {
          provide: StartGoogleSignIn,
          inject: [SIGN_IN_STORE, OIDC_PROVIDER],
          useFactory: (store: SignInStore, provider: OidcProvider) =>
            new StartGoogleSignIn(store, provider, systemClock, redirectUri),
        },
        {
          provide: FinishGoogleSignIn,
          inject: [SIGN_IN_STORE, OIDC_PROVIDER],
          useFactory: (store: SignInStore, provider: OidcProvider) =>
            new FinishGoogleSignIn(store, provider, systemClock, redirectUri),
        },
      );
      controllers.push(GoogleController);
    }
    return {
      module: IdentityModule,
      // Global, so any context's controller can use @UseGuards(SessionGuard) and @SignedIn().
      global: true,
      controllers,
      providers,
      exports: [SessionGuard, OwnerGuard, ResolveSession, GetAccount, IDENTITY_SETTINGS],
    };
  }
}
