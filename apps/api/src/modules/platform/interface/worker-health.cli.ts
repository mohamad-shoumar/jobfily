import { hostname } from 'node:os';
import { loadConfig } from '../../../config/config.js';
import { CheckWorkerHealth } from '../application/worker-health.js';
import { PgBossQueueInstances } from '../infrastructure/pg-boss-queue-instances.js';

/**
 * The worker container's health check (`deploy/compose.yml`): run inside the worker's container, it
 * exits 0 when the worker there is live and running its job loops, 1 otherwise, and prints why.
 */
const config = loadConfig(process.env);
const instances = new PgBossQueueInstances(config.databaseUrl);
try {
  const health = await new CheckWorkerHealth(instances, hostname()).execute();
  console.log(health.reason);
  process.exitCode = health.healthy ? 0 : 1;
} finally {
  await instances.close();
}
