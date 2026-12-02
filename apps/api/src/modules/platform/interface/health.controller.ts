import { Controller, Get, Inject } from '@nestjs/common';
import type { HealthResponse } from '@jobfily/shared';
import { CheckHealth } from '../application/check-health.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(CheckHealth) private readonly checkHealth: CheckHealth) {}

  @Get()
  async get(): Promise<HealthResponse> {
    return this.checkHealth.execute();
  }
}
