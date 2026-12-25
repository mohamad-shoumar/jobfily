import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type {
  DaySpend,
  Reservation,
  Settlement,
  SpendLedger,
} from '../application/ports/spend-ledger.js';

/** Any fixed number: the first half of the advisory lock key, so the day lock is ours alone. */
const SPEND_LOCK = 0x5eed_ca11;

/** Days since 1970-01-01, the second half of the lock key: one lock per UTC day. */
function dayNumber(day: string): number {
  return Math.round(Date.parse(`${day}T00:00:00Z`) / 86_400_000);
}

async function dayTotal(db: Database, day: string): Promise<DaySpend> {
  const row = await db
    .selectFrom('catalog_ai_spend')
    .select([
      sql<string>`coalesce(sum(coalesce(cost_usd, reserved_usd)), 0)`.as('spent'),
      sql<string>`count(*)`.as('postings'),
      sql<string>`coalesce(sum(calls), 0)`.as('calls'),
    ])
    .where('day', '=', day)
    .executeTakeFirstOrThrow();
  return {
    day,
    spentUsd: Number(row.spent),
    postings: Number(row.postings),
    calls: Number(row.calls),
  };
}

/**
 * The spend ledger on Postgres. `reserve` takes a transaction-scoped advisory lock for the day, sums
 * the day (settled costs, and open reservations at their reserved amount) and inserts the reservation
 * before the lock is released at commit. Two workers on different connections therefore take turns at
 * the check, and the second sees the first one's reservation. The lock is held only for that short
 * transaction, never across a model call.
 */
export class KyselySpendLedger implements SpendLedger {
  constructor(private readonly db: Database) {}

  reserve(request: {
    day: string;
    postingId: string | null;
    amountUsd: number;
    capUsd: number;
    at: Date;
  }): Promise<Reservation | null> {
    const { day, postingId, amountUsd, capUsd, at } = request;
    return this.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(${SPEND_LOCK}, ${dayNumber(day)})`.execute(trx);
      const { spentUsd } = await dayTotal(trx, day);
      // Compared in millionths of a dollar (the column's scale), so float error never flips the edge.
      if (Math.round((spentUsd + amountUsd) * 1e6) > Math.round(capUsd * 1e6)) return null;
      const { id } = await trx
        .insertInto('catalog_ai_spend')
        .values({ day, posting_id: postingId, reserved_usd: amountUsd, reserved_at: at })
        .returning('id')
        .executeTakeFirstOrThrow();
      return { id, day, amountUsd };
    });
  }

  async settle(reservationId: string, settlement: Settlement, at: Date): Promise<void> {
    await this.db
      .updateTable('catalog_ai_spend')
      .set({
        cost_usd: settlement.costUsd,
        calls: settlement.calls,
        input_tokens: settlement.inputTokens,
        cached_input_tokens: settlement.cachedInputTokens,
        output_tokens: settlement.outputTokens,
        settled_at: at,
      })
      .where('id', '=', reservationId)
      .where('settled_at', 'is', null)
      .execute();
  }

  async release(reservationId: string): Promise<void> {
    await this.db
      .deleteFrom('catalog_ai_spend')
      .where('id', '=', reservationId)
      .where('settled_at', 'is', null)
      .execute();
  }

  total(day: string): Promise<DaySpend> {
    return dayTotal(this.db, day);
  }
}
