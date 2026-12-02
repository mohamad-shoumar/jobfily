import { PostgreSqlContainer, type StartedPostgreSqlContainer } from '@testcontainers/postgresql';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    postgresAdminUrl: string;
  }
}

let container: StartedPostgreSqlContainer | undefined;

/** Starts one real Postgres 16 for the whole integration run (same major version as Neon). */
export async function setup(project: TestProject): Promise<void> {
  container = await new PostgreSqlContainer('postgres:16-alpine').start();
  project.provide('postgresAdminUrl', container.getConnectionUri());
}

export async function teardown(): Promise<void> {
  await container?.stop();
}
