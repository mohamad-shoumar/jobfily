import { z } from 'zod';
import { ConfigError } from '../../../config/config.js';

const Schema = z
  .object({
    // Off unless asked for: tests, CI and a fresh clone never call a model.
    CATALOG_AI_TAGGER: z.enum(['off', 'claude-cli']).default('off'),
    // US dollars a UTC day, at API list price as the CLI reports it. Required when the tagger is on.
    CATALOG_AI_DAILY_USD: z.coerce.number().positive().max(10_000).optional(),
    CATALOG_AI_CONCURRENCY: z.coerce.number().int().min(1).max(16).default(2),
    // A posting can take two calls (title check, then full read); both must end inside the queue's
    // 15 minute limit on one job.
    CATALOG_AI_TIMEOUT_SECONDS: z.coerce.number().int().min(10).max(400).default(120),
  })
  .superRefine((env, ctx) => {
    if (env.CATALOG_AI_TAGGER !== 'off' && env.CATALOG_AI_DAILY_USD === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['CATALOG_AI_DAILY_USD'],
        message: 'required when CATALOG_AI_TAGGER is on',
      });
    }
  });

/** How the catalog's AI tagger runs (ADR 012). */
export type CatalogAiConfig =
  | { tagger: 'off' }
  | {
      tagger: 'claude-cli';
      /** The UTC day's spend cap, in US dollars (API list-price equivalent). */
      dailyUsd: number;
      /** Postings tagged at once by one worker process. */
      concurrency: number;
      /** How long one CLI call may run. */
      timeoutMs: number;
    };

export interface CatalogConfig {
  ai: CatalogAiConfig;
}

/**
 * The catalog's own settings, read and checked at start next to `loadConfig`.
 * Errors name the variables, never their values.
 */
export function loadCatalogConfig(env: Record<string, string | undefined>): CatalogConfig {
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))].sort();
    throw new ConfigError(names);
  }
  const data = parsed.data;
  if (data.CATALOG_AI_TAGGER === 'off') return { ai: { tagger: 'off' } };
  return {
    ai: {
      tagger: data.CATALOG_AI_TAGGER,
      dailyUsd: data.CATALOG_AI_DAILY_USD!,
      concurrency: data.CATALOG_AI_CONCURRENCY,
      timeoutMs: data.CATALOG_AI_TIMEOUT_SECONDS * 1000,
    },
  };
}
