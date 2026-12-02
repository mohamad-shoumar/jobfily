import { Controller, HttpCode, Inject, Post } from '@nestjs/common';
import type { QueuePingResponse } from '@jobfily/shared';
import { SendPing } from '../application/ping.js';

@Controller('queue')
export class QueueController {
  constructor(@Inject(SendPing) private readonly sendPing: SendPing) {}

  /** Queues a ping for the worker. 202: queued, not yet answered; the answer shows in GET /health. */
  @Post('ping')
  @HttpCode(202)
  async ping(): Promise<QueuePingResponse> {
    return this.sendPing.execute();
  }
}
