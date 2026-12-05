import { type RawBuilder, sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { ExpiredRows } from '../application/delete-expired-rows.js';
import type { SweepName } from '../domain/expired-rows.js';

/**
 * One batch of each sweep: one `delete` of at most `limit` rows chosen by a subquery, so each
 * statement is short and holds its row locks only for its own rows.
 */
const BATCHES: Record<SweepName, (cutoff: Date, limit: number) => RawBuilder<unknown>> = {
  email_sign_in_tokens: (c, n) => sql`
    delete from email_sign_in_tokens where id = any(array(
      select id from email_sign_in_tokens where expires_at < ${c} limit ${n}))`,
  google_sign_in_attempts: (c, n) => sql`
    delete from google_sign_in_attempts where state_hash = any(array(
      select state_hash from google_sign_in_attempts where expires_at < ${c} limit ${n}))`,
  // expires_at never passes absolute_expires_at (a CHECK), so it covers both caps.
  sessions: (c, n) => sql`
    delete from sessions where id = any(array(
      select id from sessions where expires_at < ${c} or revoked_at < ${c} limit ${n}))`,
  sign_in_rate_limits: (c, n) => sql`
    delete from sign_in_rate_limits where ctid = any(array(
      select ctid from sign_in_rate_limits where window_start < ${c} limit ${n}))`,
  mcp_authorization_requests: (c, n) => sql`
    delete from mcp_authorization_requests where id_hash = any(array(
      select id_hash from mcp_authorization_requests where expires_at < ${c} limit ${n}))`,
  mcp_authorization_codes: (c, n) => sql`
    delete from mcp_authorization_codes where code_hash = any(array(
      select code_hash from mcp_authorization_codes where expires_at < ${c} limit ${n}))`,
  // Whole connections' tokens, once the newest of them expired: a used refresh token stays while
  // any token of its connection lives, since its reuse revokes the connection (ADR 014).
  mcp_tokens: (c, n) => sql`
    delete from mcp_tokens where grant_id = any(array(
      select grant_id from mcp_tokens group by grant_id having max(expires_at) < ${c} limit ${n}))`,
  // Its tokens go with it (on delete cascade); a code it was made from keeps no link (set null).
  mcp_grants_revoked: (c, n) => sql`
    delete from mcp_grants where id = any(array(
      select id from mcp_grants where revoked_at < ${c} limit ${n}))`,
  mcp_rate_limits: (c, n) => sql`
    delete from mcp_rate_limits where ctid = any(array(
      select ctid from mcp_rate_limits where window_start < ${c} limit ${n}))`,
  // The rule of KyselyMcpClients.pruneUnused, which runs when a new client is added.
  mcp_clients_registered: (c, n) => sql`
    delete from mcp_clients where id = any(array(
      select c.id from mcp_clients c
      where c.kind = 'registered' and c.created_at < ${c}
        and not exists (select 1 from mcp_grants g where g.client_id = c.id)
      limit ${n}))`,
  mcp_clients_documents: (c, n) => sql`
    delete from mcp_clients where id = any(array(
      select c.id from mcp_clients c
      where c.kind = 'metadata_document' and c.refresh_after < ${c}
        and not exists (select 1 from mcp_grants g where g.client_id = c.id)
      limit ${n}))`,
};

/**
 * The daily clean-up's deletes, on the plain database handle. It reads no user's data and chooses
 * rows only by their expiry, across every user: the third documented exception to data rule 7, next
 * to the stores that find who a user is (identity's sign-in store, the MCP authorization store). It
 * names the tables itself, so the worker never loads the identity or MCP modules (ADR 001).
 */
export class KyselyExpiredRows implements ExpiredRows {
  constructor(private readonly db: Database) {}

  async deleteBatch(sweep: SweepName, cutoff: Date, limit: number): Promise<number> {
    const result = await BATCHES[sweep](cutoff, limit).execute(this.db);
    return Number(result.numAffectedRows ?? 0);
  }
}
