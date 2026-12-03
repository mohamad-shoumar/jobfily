import { type DynamicModule, Module, type Provider } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { DeleteAccount, GetAccount } from '../application/account.js';
import { RequestEmailLink, SignInWithEmailLink } from '../application/email-sign-in.js';
import type { MailSender } from '../application/ports/mail-sender.js';
import type { SignInStore } from '../application/ports/sign-in-store.js';
import { ListSessions, ResolveSession, RevokeSession } from '../application/sessions.js';
import { sessionCookieName } from '../domain/cookies.js';
import { KyselyAccounts } from '../infrastructure/kysely-accounts.js';
import { KyselySessions } from '../infrastructure/kysely-sessions.js';
import { KyselySignInStore } from '../infrastructure/kysely-sign-in-store.js';
import { LogMailSender } from '../infrastructure/log-mail-sender.js';
import { AuthController } from './auth.controller.js';
import { OriginGuard, SessionGuard } from './guards.js';
import type { IdentityConfig } from './identity.config.js';
import {
  IDENTITY_SETTINGS,
  MAIL_SENDER,
  SIGN_IN_STORE,
  type IdentitySettings,
} from './identity.tokens.js';
import { MeController } from './me.controller.js';

/** What a test may put in place of an outside service. Production passes nothing. */
export interface IdentityOverrides {
  /** The mail provider. */
  mailSender?: MailSender;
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
    };
    const providers: Provider[] = [
      { provide: IDENTITY_SETTINGS, useValue: settings },
      {
        provide: SIGN_IN_STORE,
        inject: [DATABASE],
        useFactory: (db: Database) => new KyselySignInStore(db),
      },
      { provide: MAIL_SENDER, useFactory: () => overrides.mailSender ?? new LogMailSender() },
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
    ];
    return {
      module: IdentityModule,
      controllers: [AuthController, MeController],
      providers,
      exports: [SessionGuard, ResolveSession, IDENTITY_SETTINGS],
    };
  }
}
