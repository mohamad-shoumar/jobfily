import { CompiledQuery, type QueryResult } from 'kysely';

/** Runs one SQL text with its $1, $2... values; the shape pg-boss accepts as its `db` option. */
export interface SqlRunner {
  executeSql(text: string, values?: unknown[]): Promise<{ rows: unknown[] }>;
}

/**
 * A SqlRunner on a Kysely database or transaction. Given a transaction, a queue job inserted
 * through it commits or rolls back with the transaction's own writes (ADR 003).
 */
export function sqlRunner(db: {
  executeQuery<R>(query: CompiledQuery<R>): Promise<QueryResult<R>>;
}): SqlRunner {
  return {
    async executeSql(text, values = []) {
      const result = await db.executeQuery(CompiledQuery.raw(text, values));
      return { rows: result.rows as unknown[] };
    },
  };
}
