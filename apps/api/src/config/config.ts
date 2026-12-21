import { isExtensionId } from '@jobfily/shared';
import { z } from 'zod';

const Schema = z.object({
  DATABASE_URL: z
    .string()
    .url()
    .refine((v) => /^postgres(ql)?:\/\//.test(v), 'must be a postgres:// URL'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Reverse proxies in front of the api whose X-Forwarded-For is believed. 0: the client's own address.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  // The one address the api listens on; unset, every interface.
  LISTEN_HOST: z.union([z.ipv4(), z.ipv6()]).optional(),
  // The extension's id in the Chrome Web Store: the same setting the web app is built with, so one
  // value serves both. Blank until the extension is published there.
  VITE_EXTENSION_STORE_ID: z
    .string()
    .transform((v) => v.trim())
    .refine((v) => v === '' || isExtensionId(v), 'must be a Chrome extension id')
    .optional(),
});

export interface AppConfig {
  databaseUrl: string;
  port: number;
  nodeEnv: 'development' | 'test' | 'production';
  /**
   * How many reverse proxies stand in front of the api. Express then takes the client's IP from that
   * many X-Forwarded-For entries (the sign-in rate limit counts by it); with 0 the header is ignored,
   * so a client cannot choose its own IP.
   */
  trustProxyHops: number;
  /**
   * The address the api listens on, or undefined for every interface. Behind a proxy in the same
   * container (the Render image) it is the loopback, so nothing else can reach the api without the
   * proxy, whose X-Forwarded-For the api believes.
   */
  listenHost: string | undefined;
  /**
   * The id the Chrome Web Store gave the extension, or null. Its copy may call the extension's routes,
   * as the copy built from source (EXTENSION_ID) always may.
   */
  extensionStoreId: string | null;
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
    trustProxyHops: parsed.data.TRUST_PROXY_HOPS,
    listenHost: parsed.data.LISTEN_HOST,
    extensionStoreId: parsed.data.VITE_EXTENSION_STORE_ID || null,
  };
}
