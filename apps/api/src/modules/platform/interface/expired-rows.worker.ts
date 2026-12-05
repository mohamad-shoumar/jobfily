import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import {
  DeleteExpiredRows,
  EXPIRED_ROWS_CRON,
  EXPIRED_ROWS_QUEUE,
} from '../application/delete-expired-rows.js';
import type { JobQueue } from '../application/job-queue.js';
import { JOB_QUEUE } from './job-queue.module.js';

/** The daily clean-up of expired rows; one log line with the count per table. */
@Injectable()
export class ExpiredRowsWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('ExpiredRows');

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(DeleteExpiredRows) private readonly deleteExpired: DeleteExpiredRows,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.work(EXPIRED_ROWS_QUEUE, async () => {
      const counts = await this.deleteExpired.execute();
      const each = Object.entries(counts).map(([table, n]) => `${table} ${n}`);
      this.logger.log(`expired rows deleted: ${each.join(', ')}`);
    });
    await this.queue.schedule(EXPIRED_ROWS_QUEUE, EXPIRED_ROWS_CRON);
  }
}
