import pg from 'pg';

/** Any fixed number: the advisory lock a backfill holds. */
const BACKFILL_LOCK = 52_019;

/**
 * Takes the database's one place for a backfill, so two never read (and pay for) the same postings.
 * Throws when another has it. It is held by a connection of its own until the returned function is
 * called, or until the process ends; `onLost` is told when that connection breaks.
 */
export async function holdBackfill(
  databaseUrl: string,
  onLost: () => void,
): Promise<() => Promise<void>> {
  const client = new pg.Client({ connectionString: databaseUrl, connectionTimeoutMillis: 10_000 });
  // With no listener Node would end the process and print the error, which can hold the address.
  client.on('error', onLost);
  await client.connect();
  const { rows } = await client.query<{ held: boolean }>(
    'select pg_try_advisory_lock($1) as held',
    [BACKFILL_LOCK],
  );
  if (rows[0]?.held) return () => client.end();
  await client.end();
  throw new Error('another backfill is at work on this database: let it finish first');
}
