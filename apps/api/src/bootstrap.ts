import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ApiModule } from './api.module.js';
import { loadConfig } from './config/config.js';
import { readJsonBodies } from './json-body.js';
import { loadIdentityConfig } from './modules/identity/interface/identity.config.js';
import type { IdentityOverrides } from './modules/identity/interface/identity.module.js';
import type { McpOverrides } from './modules/mcp/interface/mcp.module.js';
import { loadPlatformConfig } from './modules/platform/interface/platform.config.js';

/** Outside services a test may stand in for. Production (main.api.ts) passes none. */
export interface ApiOverrides {
  identity?: IdentityOverrides;
  mcp?: McpOverrides;
}

/** Builds the api. The environment is checked first, so a bad config never opens a port or a connection. */
export async function createApi(
  env: Record<string, string | undefined>,
  overrides: ApiOverrides = {},
): Promise<INestApplication> {
  const config = loadConfig(env);
  const platform = loadPlatformConfig(env);
  const identity = loadIdentityConfig(env);
  const app = await NestFactory.create<NestExpressApplication>(
    ApiModule.forRoot(config, platform, identity, overrides.identity, overrides.mcp),
    { logger: ['error', 'warn', 'log'] },
  );
  // The client IP (the sign-in rate limit counts by it) is read through this many proxies only.
  app.getHttpAdapter().getInstance().set('trust proxy', config.trustProxyHops);
  secureHeaders(app);
  readJsonBodies(app);
  app.enableShutdownHooks();
  return app;
}

/**
 * Basic security headers on every answer, 404s included, without a new dependency. The api serves
 * JSON only. No CSP or CORP here: the web app and MCP clients call the api from other origins.
 */
function secureHeaders(app: INestApplication): void {
  // Express says "X-Powered-By: Express" by default, which tells a scanner what to try.
  app.getHttpAdapter().getInstance().disable('x-powered-by');
  app.use(
    (
      req: { url: string },
      res: { setHeader(name: string, value: string): void },
      next: () => void,
    ) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'no-referrer');
      // A person's own answers, and the owner's site counts: without this the browser's cache still
      // holds them after signing out.
      if (/^\/(?:me|autofill|owner)(?:[/?]|$)/i.test(req.url))
        res.setHeader('Cache-Control', 'no-store');
      next();
    },
  );
}

export { createWorker } from './bootstrap-worker.js';
