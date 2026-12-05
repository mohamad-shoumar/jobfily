import { describe, expect, it } from 'vitest';
import { cutoffOf, EXPIRED_ROW_SWEEPS, sweptTables } from './expired-rows.js';

const DAY = 24 * 60 * 60 * 1000;

describe('the rows the daily clean-up deletes, and how long after they expire', () => {
  it('every table whose rows expire, each with its margin past expiry', () => {
    expect(EXPIRED_ROW_SWEEPS.map((s) => [s.sweep, s.table, s.marginMs])).toEqual([
      ['email_sign_in_tokens', 'email_sign_in_tokens', DAY],
      ['google_sign_in_attempts', 'google_sign_in_attempts', DAY],
      ['sessions', 'sessions', DAY],
      ['sign_in_rate_limits', 'sign_in_rate_limits', DAY],
      ['mcp_authorization_requests', 'mcp_authorization_requests', DAY],
      ['mcp_authorization_codes', 'mcp_authorization_codes', DAY],
      ['mcp_tokens', 'mcp_tokens', DAY],
      ['mcp_grants_revoked', 'mcp_grants', 30 * DAY],
      ['mcp_rate_limits', 'mcp_rate_limits', DAY],
      ['mcp_clients_registered', 'mcp_clients', 30 * DAY],
      ['mcp_clients_documents', 'mcp_clients', DAY],
    ]);
  });

  it('revoked connections go before clients, so a client they alone kept goes in the same run', () => {
    const order = EXPIRED_ROW_SWEEPS.map((s) => s.sweep);
    expect(order.indexOf('mcp_grants_revoked')).toBeLessThan(
      order.indexOf('mcp_clients_registered'),
    );
    expect(order.indexOf('mcp_grants_revoked')).toBeLessThan(
      order.indexOf('mcp_clients_documents'),
    );
  });

  it('the tables, once each, in sweep order', () => {
    expect(sweptTables()).toEqual([
      'email_sign_in_tokens',
      'google_sign_in_attempts',
      'sessions',
      'sign_in_rate_limits',
      'mcp_authorization_requests',
      'mcp_authorization_codes',
      'mcp_tokens',
      'mcp_grants',
      'mcp_rate_limits',
      'mcp_clients',
    ]);
  });

  it('the cutoff is the margin before now: a row is deleted when it expired before it', () => {
    const now = new Date('2026-12-06T04:00:00Z');
    expect(cutoffOf(now, DAY)).toEqual(new Date('2026-12-05T04:00:00Z'));
    expect(cutoffOf(now, 30 * DAY)).toEqual(new Date('2026-11-06T04:00:00Z'));
    expect(cutoffOf(now, 0)).toEqual(now);
  });
});
