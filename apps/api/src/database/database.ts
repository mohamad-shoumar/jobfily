import { Logger } from '@nestjs/common';
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import type { DB } from './schema.js';

export type Database = Kysely<DB>;

export interface DatabaseOptions {
  /** Connections in the pool. Small on purpose: api and worker share one Neon compute (ADR 002: the cost note). */
  max?: number;
  /** How long opening a connection may take, in ms. */
  connectTimeoutMs?: number;
  /**
   * How long one query may run, in ms. Postgres enforces it (`statement_timeout`) and cancels the
   * statement with SQLSTATE 57014, so the work stops on the server too. This process also stops
   * waiting `CLIENT_GRACE_MS` later, which bounds a query on a connection whose network died without
   * closing. `null` for migrations, which may build big indexes: no limit on either side.
   */
  queryTimeoutMs?: number | null;
  /** Gets the message of an error on an idle connection. Never the error object, which holds the password. */
  onError?: (message: string) => void;
}

/** Long enough for a suspended Neon compute to wake (a few seconds); short enough that a black-holed host fails. */
export const CONNECT_TIMEOUT_MS = 10_000;
export const QUERY_TIMEOUT_MS = 30_000;
/**
 * How much longer the client waits than the server's limit. The server's clock starts when the
 * statement arrives, after the client's has started, so equal limits would race: the client would
 * often give up first, leaving Postgres still running the query on a connection the pool thinks is
 * free. With the client a little later, the server's cancel (a clean error, the connection reusable)
 * comes first whenever the network is alive; the client's own timer fires only when it is not.
 */
export const CLIENT_GRACE_MS = 1_000;

const logger = new Logger('Database');

/** Drops anything that looks like a connection string, in case a driver message ever carries one. */
function withoutUrls(message: string): string {
  return message.replace(/postgres(?:ql)?:\/\/\S+/gi, '[database url]');
}

export function createDatabase(url: string, options: DatabaseOptions = {}): Database {
  const queryTimeoutMs =
    options.queryTimeoutMs === undefined ? QUERY_TIMEOUT_MS : options.queryTimeoutMs;
  const pool = new pg.Pool({
    connectionString: url,
    max: options.max ?? 5,
    connectionTimeoutMillis: options.connectTimeoutMs ?? CONNECT_TIMEOUT_MS,
    // Sent as a startup parameter on each new connection. Fine on a direct connection (ADR 002);
    // a PgBouncer pooled endpoint may refuse unknown startup parameters.
    ...(queryTimeoutMs === null
      ? {}
      : { statement_timeout: queryTimeoutMs, query_timeout: queryTimeoutMs + CLIENT_GRACE_MS }),
  });
  // An idle connection the server closes (a Neon restart, an admin kill) makes the pool emit 'error'.
  // With no listener Node throws it and the whole process dies; the pool already drops that
  // connection and opens a new one on the next query, so logging is all that is needed.
  const onError = options.onError ?? ((message: string) => logger.error(message));
  pool.on('error', (error: Error) =>
    onError(`idle database connection lost: ${withoutUrls(error.message)}`),
  );
  return new Kysely<DB>({ dialect: new PostgresDialect({ pool }) });
}
