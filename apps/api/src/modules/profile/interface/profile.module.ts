import { Module } from '@nestjs/common';
import { MAX_RESUME_BYTES } from '@jobfily/shared';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import {
  DeleteResume,
  GetProfile,
  GetResume,
  UpdateProfile,
  UploadResume,
} from '../application/profile.js';
import { GetResumeText } from '../application/resume-text.js';
import { GetWorkHistory, SaveWorkHistory } from '../application/work-history.js';
import { KyselyProfiles } from '../infrastructure/kysely-profiles.js';
import { KyselyResumes } from '../infrastructure/kysely-resumes.js';
import { KyselyWorkHistories } from '../infrastructure/kysely-work-histories.js';
import { ChildProcessPdfText } from '../infrastructure/pdf-text.js';
import { ProfileController } from './profile.controller.js';
import { WorkHistoryController } from './work-history.controller.js';
import { FillEmptyProfileFacts, TakeBackProfileFacts } from '../application/facts.js';

/**
 * Wiring only: the api side of /me/profile, /me/resume and /me/work-history (SessionGuard comes from
 * the global identity module). The worker never loads it. The use cases other contexts call are
 * exported (ADR 016).
 */
@Module({
  controllers: [ProfileController, WorkHistoryController],
  providers: [
    {
      provide: GetProfile,
      inject: [DATABASE],
      useFactory: (db: Database) => new GetProfile(new KyselyProfiles(db), new KyselyResumes(db)),
    },
    {
      provide: UpdateProfile,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new UpdateProfile(new KyselyProfiles(db), new KyselyResumes(db), systemClock),
    },
    {
      provide: UploadResume,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new UploadResume(new KyselyResumes(db), systemClock, MAX_RESUME_BYTES),
    },
    {
      provide: GetResume,
      inject: [DATABASE],
      useFactory: (db: Database) => new GetResume(new KyselyResumes(db)),
    },
    {
      provide: DeleteResume,
      inject: [DATABASE],
      useFactory: (db: Database) => new DeleteResume(new KyselyResumes(db)),
    },
    {
      // One for the process: it keeps the line, so one PDF is read at a time.
      provide: GetResumeText,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new GetResumeText(new KyselyResumes(db), new ChildProcessPdfText()),
    },
    {
      provide: FillEmptyProfileFacts,
      inject: [DATABASE],
      useFactory: (db: Database) => new FillEmptyProfileFacts(new KyselyProfiles(db), systemClock),
    },
    {
      provide: TakeBackProfileFacts,
      inject: [DATABASE],
      useFactory: (db: Database) => new TakeBackProfileFacts(new KyselyProfiles(db), systemClock),
    },
    {
      provide: GetWorkHistory,
      inject: [DATABASE],
      useFactory: (db: Database) => new GetWorkHistory(new KyselyWorkHistories(db)),
    },
    {
      provide: SaveWorkHistory,
      inject: [DATABASE],
      useFactory: (db: Database) => new SaveWorkHistory(new KyselyWorkHistories(db), systemClock),
    },
  ],
  exports: [
    GetProfile,
    GetResume,
    GetResumeText,
    GetWorkHistory,
    SaveWorkHistory,
    FillEmptyProfileFacts,
    TakeBackProfileFacts,
  ],
})
export class ProfileModule {}
