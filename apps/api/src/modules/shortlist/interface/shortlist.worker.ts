import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import {
  RefreshTitleWordWeights,
  TITLE_WEIGHTS_CRON,
  TITLE_WEIGHTS_QUEUE,
} from '../application/refresh-title-word-weights.js';

/** Weighs the open titles' words once a day, at 12:00 UTC, once the daily fetch (02:00) has had 10 hours. */
@Injectable()
export class ShortlistWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('ShortlistTitleWeights');

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(RefreshTitleWordWeights) private readonly refresh: RefreshTitleWordWeights,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.work(TITLE_WEIGHTS_QUEUE, async () => {
      const { written, removed } = await this.refresh.execute();
      this.logger.log(`title word weights: ${written} written, ${removed} removed`);
    });
    await this.queue.schedule(TITLE_WEIGHTS_QUEUE, TITLE_WEIGHTS_CRON);
  }
}
