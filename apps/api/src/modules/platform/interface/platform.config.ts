import { z } from 'zod';
import { ConfigError } from '../../../config/config.js';
import type { QueueTiming } from '../infrastructure/pg-boss-job-queue.js';

const Schema = z.object({
  // pg-boss refuses under 0.5 s; over 5 min a queued job waits too long for a worker to look.
  QUEUE_POLLING_SECONDS: z.coerce.number().min(0.5).max(300).default(30),
  QUEUE_SUPERVISE_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  PING_ROUTE: z.enum(['on', 'off']).default('off'),
});

export interface PlatformConfig {
  /**
   * Whether POST /queue/ping is mounted. It is the walking skeleton's demo (E0) and has no auth,
   * so it is off unless asked for: the e2e run and local runs turn it on.
   */
  pingRoute: boolean;
  queue: QueueTiming;
}

/**
 * The platform's own settings, read and checked at start next to `loadConfig`.
 * Errors name the variables, never their values.
 */
export function loadPlatformConfig(env: Record<string, string | undefined>): PlatformConfig {
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))].sort();
    throw new ConfigError(names);
  }
  return {
    pingRoute: parsed.data.PING_ROUTE === 'on',
    queue: {
      pollingSeconds: parsed.data.QUEUE_POLLING_SECONDS,
      superviseSeconds: parsed.data.QUEUE_SUPERVISE_SECONDS,
    },
  };
}
