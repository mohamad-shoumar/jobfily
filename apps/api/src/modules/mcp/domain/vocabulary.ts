/**
 * The fixed lists of the MCP tables (migration 0010). Each equals a CHECK list in the database, and
 * an integration test compares them (data rule 5).
 */

/** How a client got its id: registered here (RFC 7591), or its own metadata document URL. */
export const CLIENT_KINDS = ['registered', 'metadata_document'] as const;
export type ClientKind = (typeof CLIENT_KINDS)[number];

/** Why a connection was revoked. */
export const REVOKE_REASONS = [
  'user',
  'logout_everywhere',
  'refresh_reuse',
  'code_reuse',
  'token_revoked',
] as const;
export type RevokeReason = (typeof REVOKE_REASONS)[number];

export const TOKEN_KINDS = ['access', 'refresh'] as const;
export type TokenKind = (typeof TOKEN_KINDS)[number];

export const LIMIT_SCOPES = ['connection', 'registration', 'authorize'] as const;
export type LimitScope = (typeof LIMIT_SCOPES)[number];
