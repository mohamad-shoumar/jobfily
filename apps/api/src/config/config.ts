import { z } from 'zod';

const Schema = z.object({
  DATABASE_URL: z
    .string()
    .url()
    .refine((v) => /^postgres(ql)?:\/\//.test(v), 'must be a postgres:// URL'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
});

export interface AppConfig {
  databaseUrl: string;
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
}

/** Thrown at start when the environment is wrong. Holds variable names only, never their values. */
export class ConfigError extends Error {
  constructor(readonly variables: string[]) {
    super(`Bad or missing environment variables: ${variables.join(', ')}`);
    this.name = 'ConfigError';
  }
}

/** Reads and checks the environment once, at start, so a missing value stops the process right away. */
export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))].sort();
    throw new ConfigError(names);
  }
  return {
    databaseUrl: parsed.data.DATABASE_URL,
    port: parsed.data.PORT,
    nodeEnv: parsed.data.NODE_ENV,
  };
}
