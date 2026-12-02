import { createServer, type AddressInfo, type Socket } from 'node:net';
import { sql } from 'kysely';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { createTestDatabase, type TestDatabase } from '../testing/test-database.js';
import { createDatabase } from './database.js';

describe('the database pool', () => {
  let t: TestDatabase;
  beforeAll(async () => {
    t = await createTestDatabase({ migrate: false });
  });
  afterAll(async () => t?.destroy());

  it('survives an idle connection being killed (as when Neon restarts), logging the message but never the URL', async () => {
    const logged: string[] = [];
    let onLogged!: () => void;
    const loggedOnce = new Promise<void>((resolve) => (onLogged = resolve));
    const db = createDatabase(t.url, {
      max: 1,
      onError: (message) => {
        logged.push(message);
        onLogged();
      },
    });
    try {
      // One query leaves one idle connection in the pool; kill it from outside, as a restart does.
      const { rows } = await sql<{ pid: number }>`select pg_backend_pid() as pid`.execute(db);
      const admin = new pg.Client({ connectionString: inject('postgresAdminUrl') });
      await admin.connect();
      try {
        await admin.query('select pg_terminate_backend($1)', [rows[0]!.pid]);
      } finally {
        await admin.end();
      }
      await loggedOnce;

      expect(logged).toHaveLength(1);
      expect(logged[0]).toMatch(/terminat/i);
      const password = decodeURIComponent(new URL(t.url).password);
      expect(logged[0]).not.toContain(t.url);
      expect(logged[0]).not.toContain(`:${password}@`);

      // The pool drops the dead connection and opens a new one for the next query.
      const after = await sql<{ one: number }>`select 1 as one`.execute(db);
      expect(after.rows[0]!.one).toBe(1);
    } finally {
      await db.destroy();
    }
  });

  it('gives up opening a connection to a host that accepts it and then says nothing, after the connect timeout', async () => {
    const sockets = new Set<Socket>();
    const blackHole = createServer((socket) => void sockets.add(socket));
    await new Promise<void>((resolve) => blackHole.listen(0, '127.0.0.1', resolve));
    const { port } = blackHole.address() as AddressInfo;
    const db = createDatabase(`postgres://nobody:x@127.0.0.1:${port}/none`, {
      connectTimeoutMs: 300,
    });
    try {
      const started = performance.now();
      const outcome = await Promise.race([
        sql`select 1`.execute(db).then(
          () => 'answered',
          (error: Error) => error.message,
        ),
        new Promise<string>((resolve) => setTimeout(() => resolve('still waiting'), 3_000)),
      ]);
      expect(outcome).toMatch(/timeout/i);
      expect(performance.now() - started).toBeLessThan(3_000);
      expect(sockets.size).toBeGreaterThan(0);
    } finally {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => blackHole.close(resolve));
      await db.destroy();
    }
  });

  it('gives up on a query stuck past the query timeout, and the pool answers again once the database does', async () => {
    await sql`create table held (id int)`.execute(t.db);
    const db = createDatabase(t.url, { max: 1, queryTimeoutMs: 300 });
    // A real stuck query: another session holds the table locked, so the read waits.
    const locker = new pg.Client({ connectionString: t.url });
    await locker.connect();
    try {
      await locker.query('begin');
      await locker.query('lock table held in access exclusive mode');
      const outcome = await Promise.race([
        sql`select * from held`.execute(db).then(
          () => 'answered',
          (error: Error) => error.message,
        ),
        new Promise<string>((resolve) => setTimeout(() => resolve('still waiting'), 3_000)),
      ]);
      expect(outcome).toMatch(/timeout/i);

      await locker.query('rollback');
      const after = await sql<{ one: number }>`select 1 as one`.execute(db);
      expect(after.rows[0]!.one).toBe(1);
    } finally {
      await locker.end();
      await db.destroy();
    }
  });
});
