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
import { KyselyProfiles } from '../infrastructure/kysely-profiles.js';
import { KyselyResumes } from '../infrastructure/kysely-resumes.js';
import { ProfileController } from './profile.controller.js';

/**
 * Wiring only: the api side of /me/profile and /me/resume (SessionGuard comes from the global
 * identity module). The worker never loads it, and no MCP tool reads the profile yet (ADR 016).
 */
@Module({
  controllers: [ProfileController],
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
  ],
})
export class ProfileModule {}
