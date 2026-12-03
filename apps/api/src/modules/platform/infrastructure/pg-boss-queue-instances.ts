import { PgBoss } from 'pg-boss';
import pg from 'pg';
import type { QueueInstance, QueueInstances } from '../application/worker-health.js';

/**
 * pg-boss's instance registry, read through its public `getInstances()`. pg-boss is handed a
 * one-connection pool of our own and is never started, so reading the registry runs no timers,
 * no migrations and no maintenance: one query per check.
 */
export class PgBossQueueInstances implements QueueInstances {
  private readonly pool: pg.Pool;
  private readonly boss: PgBoss;

  constructor(databaseUrl: string) {
    this.pool = new pg.Pool({ connectionString: databaseUrl, max: 1 });
    this.boss = new PgBoss({
      db: { executeSql: (text: string, values?: unknown[]) => this.pool.query(text, values) },
    });
  }

  async list(): Promise<QueueInstance[]> {
    const rows = await this.boss.getInstances();
    return rows.map((row) => ({
      name: row.name,
      host: row.host,
      live: row.live,
      startedOn: new Date(row.startedOn),
      loops: row.workers.length,
    }));
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}
