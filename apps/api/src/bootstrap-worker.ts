import 'reflect-metadata';
import type { INestApplicationContext } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { loadConfig } from './config/config.js';
import { loadCatalogConfig } from './modules/catalog/interface/catalog.config.js';
import { loadPlatformConfig } from './modules/platform/interface/platform.config.js';
import { WorkerModule } from './worker.module.js';

// A file of its own, so the worker process never loads the api's modules and HTTP controllers.
/** Builds the worker: the queue handlers, no HTTP server (ADR 001). */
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
