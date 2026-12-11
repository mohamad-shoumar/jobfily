import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import {
  DeleteSavedAnswer,
  ListJobAnswers,
  ListSavedAnswers,
  SaveAnswersForAllJobs,
  SaveJobAnswers,
} from '../application/answers.js';
import { KyselyJobAnswers, KyselySavedAnswers } from '../infrastructure/kysely-answers.js';
import { AnswersController } from './answers.controller.js';

/**
 * Wiring only: the signed-in user's saved answers, /me/answers (SessionGuard comes from the global
 * identity module). The use cases other contexts call are exported. The worker never loads it.
 */
@Module({
  controllers: [AnswersController],
  providers: [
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
  exports: [ListSavedAnswers, SaveAnswersForAllJobs, ListJobAnswers, SaveJobAnswers],
})
export class AutofillModule {}
