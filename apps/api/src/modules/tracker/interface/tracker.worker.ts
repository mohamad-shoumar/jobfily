import { Inject, Injectable, Logger, type OnApplicationBootstrap } from '@nestjs/common';
import type { JobQueue } from '../../platform/application/job-queue.js';
import { JOB_QUEUE } from '../../platform/interface/job-queue.module.js';
import { CloseNoReply, NO_REPLY_CRON, NO_REPLY_QUEUE } from '../application/close-no-reply.js';

/** The daily close of applications with no reply; one log line with the count. */
@Injectable()
export class TrackerWorker implements OnApplicationBootstrap {
  private readonly logger = new Logger('TrackerNoReply');

  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(CloseNoReply) private readonly closeNoReply: CloseNoReply,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.work(NO_REPLY_QUEUE, async () => {
      this.logger.log(`applications closed with no reply: ${await this.closeNoReply.execute()}`);
    });
    await this.queue.schedule(NO_REPLY_QUEUE, NO_REPLY_CRON);
  }
}
