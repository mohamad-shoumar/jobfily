import { z } from 'zod';

/** The last ping the worker answered: proof that the api, the queue and the worker all work together. */
export const QueueRoundTrip = z.object({
  jobId: z.string(),
  answeredBy: z.literal('worker'),
  answeredAt: z.string(),
});
export type QueueRoundTrip = z.infer<typeof QueueRoundTrip>;

/** What GET /health returns: the api's own status plus the last queue round trip the worker answered. */
export const HealthResponse = z.object({
  status: z.literal('ok'),
  database: z.enum(['up', 'down']),
  queueRoundTrip: QueueRoundTrip.nullable(),
});
export type HealthResponse = z.infer<typeof HealthResponse>;

/** What POST /queue/ping returns: the id of the queued job, to look for in /health. */
export const QueuePingResponse = z.object({ jobId: z.string() });
export type QueuePingResponse = z.infer<typeof QueuePingResponse>;
