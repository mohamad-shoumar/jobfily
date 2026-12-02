import type { PingAnswers } from './ping.js';

/** Port: can the app reach its database right now? */
export interface DatabaseProbe {
  isUp(): Promise<boolean>;
}

export interface HealthReport {
  status: 'ok';
  database: 'up' | 'down';
  queueRoundTrip: { jobId: string; answeredBy: 'worker'; answeredAt: string } | null;
}

/** How long each of the two reads behind /health may take before it counts as failed. */
export const HEALTH_STEP_TIMEOUT_MS = 2_000;

const TIMED_OUT = Symbol('timed out');

/** `work`, or TIMED_OUT if it takes longer than `ms`. The timer never keeps the process alive. */
async function within<T>(ms: number, work: Promise<T>): Promise<T | typeof TIMED_OUT> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<typeof TIMED_OUT>((resolve) => {
    timer = setTimeout(() => resolve(TIMED_OUT), ms);
    timer.unref?.();
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Use case behind GET /health. The api answers even when the database is down, so a deploy check
 * can say which part failed. Each read is bounded, so a database that never answers (a black-holed
 * host, a held lock) gives a quick answer instead of a hung request.
 */
export class CheckHealth {
  constructor(
    private readonly probe: DatabaseProbe,
    private readonly answers: PingAnswers,
    private readonly stepTimeoutMs = HEALTH_STEP_TIMEOUT_MS,
  ) {}

  async execute(): Promise<HealthReport> {
    const up = await within(
      this.stepTimeoutMs,
      this.probe.isUp().catch(() => false),
    );
    if (up !== true) return { status: 'ok', database: 'down', queueRoundTrip: null };

    // The database answered but the last round trip can't be read (or not in time): say the
    // database is up and the round trip unknown, rather than failing the whole check with a 500.
    const latest = await within(
      this.stepTimeoutMs,
      this.answers.latest().catch(() => null),
    );
    return {
      status: 'ok',
      database: 'up',
      queueRoundTrip:
        latest && latest !== TIMED_OUT
          ? {
              jobId: latest.jobId,
              answeredBy: 'worker',
              answeredAt: latest.answeredAt.toISOString(),
            }
          : null,
    };
  }
}
