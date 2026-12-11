import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import {
  GetApplication,
  ListApplications,
  MoveApplication,
  PageApplications,
  RemoveApplication,
  SaveApplication,
} from '../application/applications.js';
import { MarkApplied } from '../application/mark-applied.js';
import { KyselyApplications } from '../infrastructure/kysely-applications.js';
import { ApplicationsController } from './applications.controller.js';

/** A use case of the tracker on its repository, with the clock (RemoveApplication ignores it). */
const useCase = <T>(UseCase: new (store: KyselyApplications, clock: typeof systemClock) => T) => ({
  provide: UseCase,
  inject: [DATABASE],
  useFactory: (db: Database) => new UseCase(new KyselyApplications(db), systemClock),
});

const USE_CASES = [
  ListApplications,
  PageApplications,
  GetApplication,
  SaveApplication,
  MoveApplication,
  RemoveApplication,
  MarkApplied,
];

/**
 * Wiring only: the api side of /me/applications (SessionGuard comes from the global identity
 * module). The use cases are exported: other contexts save and move cards through the same ones.
 */
@Module({
  controllers: [ApplicationsController],
  providers: USE_CASES.map((UseCase) => useCase<unknown>(UseCase)),
  exports: USE_CASES,
})
export class TrackerModule {}
