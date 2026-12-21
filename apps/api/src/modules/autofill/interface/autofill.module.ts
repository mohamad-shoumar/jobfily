import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { FetchHttpClient } from '../../catalog/infrastructure/http/fetch-http-client.js';
import { GetAccount } from '../../identity/application/account.js';
import {
  IDENTITY_SETTINGS,
  type IdentitySettings,
} from '../../identity/interface/identity.tokens.js';
import { AuthenticateBearer, CountConnectionRequest } from '../../mcp/application/oauth.js';
import { mcpEndpoints } from '../../mcp/domain/resource.js';
import { KyselyAuthorizationStore } from '../../mcp/infrastructure/kysely-authorization-store.js';
import { FillEmptyProfileFacts, TakeBackProfileFacts } from '../../profile/application/facts.js';
import { GetProfile } from '../../profile/application/profile.js';
import { GetWorkHistory } from '../../profile/application/work-history.js';
import { ProfileModule } from '../../profile/interface/profile.module.js';
import { SaveApplication } from '../../tracker/application/applications.js';
import { TrackerModule } from '../../tracker/interface/tracker.module.js';
import {
  DeleteJobAnswer,
  DeleteSavedAnswer,
  FindAnswerSource,
  ListAllJobAnswers,
  ListJobAnswers,
  ListSavedAnswers,
  SaveAnswersForAllJobs,
  SaveJobAnswers,
} from '../application/answers.js';
import { GetFormCategories } from '../application/form-categories.js';
import { GetFormQuestions } from '../application/form-questions.js';
import { GetFillPlan, ReportRun, SaveFormAnswers, UndoFormAnswer } from '../application/fill.js';
import { KyselyJobAnswers, KyselySavedAnswers } from '../infrastructure/kysely-answers.js';
import { KyselyFillJobs } from '../infrastructure/kysely-fill-jobs.js';
import { JobSiteQuestions } from '../infrastructure/job-site-questions.js';
import { KyselyQuestionCategories } from '../infrastructure/kysely-question-categories.js';
import { KyselyRuns } from '../infrastructure/kysely-runs.js';
import {
  AllJobAnswersController,
  AnswersController,
  JobAnswersController,
} from './answers.controller.js';
import { AutofillController } from './autofill.controller.js';

/**
 * Wiring only: the signed-in user's saved answers, /me/answers (SessionGuard comes from the global
 * identity module), and the extension's routes, /autofill (ExtensionGuard). The use cases other
 * contexts call are exported. The worker never loads it.
 */
@Module({
  imports: [ProfileModule, TrackerModule],
  controllers: [
    AnswersController,
    AllJobAnswersController,
    JobAnswersController,
    AutofillController,
  ],
  providers: [
    {
      // For ExtensionGuard: the same tokens as the MCP server's, but only those issued for Autofill.
      provide: AuthenticateBearer,
      inject: [DATABASE, IDENTITY_SETTINGS],
      useFactory: (db: Database, { appOrigin }: IdentitySettings) =>
        new AuthenticateBearer(
          new KyselyAuthorizationStore(db),
          mcpEndpoints(appOrigin).autofillResource,
          systemClock,
        ),
    },
    {
      provide: CountConnectionRequest,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new CountConnectionRequest(new KyselyAuthorizationStore(db), systemClock),
    },
    {
      provide: GetFillPlan,
      inject: [
        DATABASE,
        GetAccount,
        GetProfile,
        GetWorkHistory,
        ListSavedAnswers,
        ListJobAnswers,
        GetFormQuestions,
      ],
      useFactory: (
        db: Database,
        account: GetAccount,
        profile: GetProfile,
        workHistory: GetWorkHistory,
        savedAnswers: ListSavedAnswers,
        jobAnswers: ListJobAnswers,
        formQuestions: GetFormQuestions,
      ) =>
        new GetFillPlan(
          new KyselyFillJobs(db),
          account,
          profile,
          workHistory,
          savedAnswers,
          jobAnswers,
          formQuestions,
          new KyselyQuestionCategories(db),
        ),
    },
    {
      provide: ReportRun,
      inject: [DATABASE, SaveApplication],
      useFactory: (db: Database, cards: SaveApplication) =>
        new ReportRun(new KyselyRuns(db), cards, systemClock),
    },
    {
      provide: SaveFormAnswers,
      inject: [
        DATABASE,
        SaveAnswersForAllJobs,
        SaveJobAnswers,
        SaveApplication,
        FillEmptyProfileFacts,
      ],
      useFactory: (
        db: Database,
        forAllJobs: SaveAnswersForAllJobs,
        forThisJob: SaveJobAnswers,
        cards: SaveApplication,
        facts: FillEmptyProfileFacts,
      ) => new SaveFormAnswers(new KyselyFillJobs(db), forAllJobs, forThisJob, cards, facts),
    },
    {
      provide: UndoFormAnswer,
      inject: [DATABASE, TakeBackProfileFacts],
      useFactory: (db: Database, facts: TakeBackProfileFacts) =>
        new UndoFormAnswer(
          new KyselyFillJobs(db),
          new KyselySavedAnswers(db),
          new KyselyJobAnswers(db),
          facts,
          systemClock,
        ),
    },
    {
      provide: GetFormCategories,
      inject: [DATABASE, ListSavedAnswers],
      useFactory: (db: Database, savedAnswers: ListSavedAnswers) =>
        new GetFormCategories(
          new KyselyQuestionCategories(db),
          savedAnswers,
          new KyselyFillJobs(db),
          systemClock,
        ),
    },
    {
      provide: GetFormQuestions,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new GetFormQuestions(
          new KyselyRuns(db),
          new KyselyFillJobs(db),
          // Someone is waiting for the answer: one short try. A form's questions are a few KB, with
          // the ad beside them.
          new JobSiteQuestions(
            new FetchHttpClient({ timeoutMs: 8000, maxRetries: 0, maxBodyBytes: 2_000_000 }),
            systemClock,
          ),
        ),
    },
    {
      provide: ListSavedAnswers,
      inject: [DATABASE],
      useFactory: (db: Database) => new ListSavedAnswers(new KyselySavedAnswers(db)),
    },
    {
      provide: SaveAnswersForAllJobs,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new SaveAnswersForAllJobs(new KyselySavedAnswers(db), systemClock),
    },
    {
      provide: DeleteSavedAnswer,
      inject: [DATABASE],
      useFactory: (db: Database) => new DeleteSavedAnswer(new KyselySavedAnswers(db)),
    },
    {
      provide: FindAnswerSource,
      inject: [DATABASE],
      useFactory: (db: Database) => new FindAnswerSource(new KyselyFillJobs(db)),
    },
    {
      provide: ListAllJobAnswers,
      inject: [DATABASE],
      useFactory: (db: Database) => new ListAllJobAnswers(new KyselyJobAnswers(db)),
    },
    {
      provide: DeleteJobAnswer,
      inject: [DATABASE],
      useFactory: (db: Database) => new DeleteJobAnswer(new KyselyJobAnswers(db)),
    },
    {
      provide: ListJobAnswers,
      inject: [DATABASE],
      useFactory: (db: Database) => new ListJobAnswers(new KyselyJobAnswers(db)),
    },
    {
      provide: SaveJobAnswers,
      inject: [DATABASE],
      useFactory: (db: Database) => new SaveJobAnswers(new KyselyJobAnswers(db), systemClock),
    },
  ],
  exports: [
    ListSavedAnswers,
    SaveAnswersForAllJobs,
    ListJobAnswers,
    SaveJobAnswers,
    SaveFormAnswers,
    GetFormQuestions,
    GetFormCategories,
  ],
})
export class AutofillModule {}
