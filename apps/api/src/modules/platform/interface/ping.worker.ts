import { Inject, Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { JobQueue } from '../application/job-queue.js';
import { AnswerPing, PING_QUEUE } from '../application/ping.js';
import { JOB_QUEUE } from './job-queue.module.js';

/** Queue handler: the worker answers each ping job. */
@Injectable()
export class PingWorker implements OnApplicationBootstrap {
  constructor(
    @Inject(JOB_QUEUE) private readonly queue: JobQueue,
    @Inject(AnswerPing) private readonly answerPing: AnswerPing,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.queue.work(PING_QUEUE, (job) => this.answerPing.execute(job.id));
  }
}
