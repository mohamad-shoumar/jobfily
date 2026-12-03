import 'reflect-metadata';
import type { INestApplication, INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ApiModule } from './api.module.js';
import { loadConfig } from './config/config.js';
import { loadCatalogConfig } from './modules/catalog/interface/catalog.config.js';
import { loadPlatformConfig } from './modules/platform/interface/platform.config.js';
import { WorkerModule } from './worker.module.js';

/** Builds the api. The environment is checked first, so a bad config never opens a port or a connection. */
export async function createApi(
  env: Record<string, string | undefined>,
): Promise<INestApplication> {
  const config = loadConfig(env);
  const app = await NestFactory.create(ApiModule.forRoot(config, loadPlatformConfig(env)), {
    logger: ['error', 'warn', 'log'],
  });
  secureHeaders(app);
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
    (_req: unknown, res: { setHeader(name: string, value: string): void }, next: () => void) => {
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('X-Frame-Options', 'DENY');
      res.setHeader('Referrer-Policy', 'no-referrer');
      next();
    },
  );
}

export async function createWorker(
  env: Record<string, string | undefined>,
): Promise<INestApplicationContext> {
  const config = loadConfig(env);
  const app = await NestFactory.createApplicationContext(
    WorkerModule.forRoot(config, loadPlatformConfig(env), loadCatalogConfig(env)),
  );
  app.enableShutdownHooks();
  return app;
}
