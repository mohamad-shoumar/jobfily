import { Module } from '@nestjs/common';
import { DATABASE } from '../../../database/database.module.js';
import type { Database } from '../../../database/database.js';
import { systemClock } from '../../../shared/clock.js';
import { GetShortlist } from '../application/get-shortlist.js';
import { KyselyShortlist } from '../infrastructure/kysely-shortlist.js';
import { KyselyTitleWordWeights } from '../infrastructure/kysely-title-word-weights.js';
import { ShortlistController } from './shortlist.controller.js';

/** Wiring only: the api side, GET /shortlist. */
@Module({
  controllers: [ShortlistController],
  providers: [
    {
      provide: GetShortlist,
      inject: [DATABASE],
      useFactory: (db: Database) =>
        new GetShortlist(new KyselyShortlist(db), new KyselyTitleWordWeights(db), systemClock),
    },
  ],
})
export class ShortlistModule {}
