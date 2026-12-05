const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * One kind of row the daily clean-up deletes (data rule 3 keeps tables to what is needed). Each
 * names its table and how long after a row stops being any use it is deleted. The rule for each
 * sweep (which time it reads) is in the adapter that runs it, `KyselyExpiredRows`.
 */
export interface ExpiredRowSweep {
  sweep:
    | 'email_sign_in_tokens'
    | 'google_sign_in_attempts'
    | 'sessions'
    | 'sign_in_rate_limits'
    | 'mcp_authorization_requests'
    | 'mcp_authorization_codes'
    | 'mcp_tokens'
    | 'mcp_grants_revoked'
    | 'mcp_rate_limits'
    | 'mcp_clients_registered'
    | 'mcp_clients_documents';
  table: string;
  marginMs: number;
}

export type SweepName = ExpiredRowSweep['sweep'];

/**
 * Every table whose rows expire, in the order they are swept. A day past expiry for rows that are
 * useless the moment they expire (they are refused as expired before that, so the day only keeps
 * them in view while a problem is looked into). The exceptions:
 * - a connection's tokens go only when its newest token expired over a day ago: until then a used
 *   refresh token must stay, because its reuse revokes the connection (ADR 014);
 * - a revoked connection stays 30 days, so its reason can still be read, then goes with its tokens;
 * - a registered client no connection holds goes 30 days after it was registered, and a metadata
 *   document's copy no connection holds a day after it was due to be read again: the same rule as
 *   when a new client is added. Revoked connections go first, so a client only they held goes in the
 *   same run.
 */
export const EXPIRED_ROW_SWEEPS: readonly ExpiredRowSweep[] = [
  { sweep: 'email_sign_in_tokens', table: 'email_sign_in_tokens', marginMs: DAY_MS },
  { sweep: 'google_sign_in_attempts', table: 'google_sign_in_attempts', marginMs: DAY_MS },
  { sweep: 'sessions', table: 'sessions', marginMs: DAY_MS },
  { sweep: 'sign_in_rate_limits', table: 'sign_in_rate_limits', marginMs: DAY_MS },
  { sweep: 'mcp_authorization_requests', table: 'mcp_authorization_requests', marginMs: DAY_MS },
  { sweep: 'mcp_authorization_codes', table: 'mcp_authorization_codes', marginMs: DAY_MS },
  { sweep: 'mcp_tokens', table: 'mcp_tokens', marginMs: DAY_MS },
  { sweep: 'mcp_grants_revoked', table: 'mcp_grants', marginMs: 30 * DAY_MS },
  { sweep: 'mcp_rate_limits', table: 'mcp_rate_limits', marginMs: DAY_MS },
  { sweep: 'mcp_clients_registered', table: 'mcp_clients', marginMs: 30 * DAY_MS },
  { sweep: 'mcp_clients_documents', table: 'mcp_clients', marginMs: DAY_MS },
];

/** The tables swept, once each, in sweep order. */
export function sweptTables(): string[] {
  return [...new Set(EXPIRED_ROW_SWEEPS.map((s) => s.table))];
}

/** Rows whose time is before this are deleted: `marginMs` before now. */
export function cutoffOf(now: Date, marginMs: number): Date {
  return new Date(now.getTime() - marginMs);
}
