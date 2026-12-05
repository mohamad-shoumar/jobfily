import type { McpScope } from '../../domain/scopes.js';
import type { ClientKind } from './mcp-clients.js';
import type { RevokeReason } from './authorization-store.js';

/** An assistant the user connected, as their account page lists it. */
export interface Connection {
  id: string;
  clientId: string;
  clientKind: ClientKind;
  clientName: string | null;
  scopes: McpScope[];
  connectedAt: Date;
  /**
   * No token of it can be used any more: every access token and every refresh token not yet used
   * has expired, or the daily clean-up deleted them. The assistant must connect again; the
   * connection stays until the user disconnects it (ADR 014).
   */
  expired: boolean;
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface Connections {
  /** The user's connections not revoked, newest first, each expired or not at `now`. */
  list(userId: string, now: Date): Promise<Connection[]>;
  /** Revokes one of the user's live connections. False when the user has no such live connection. */
  revoke(userId: string, connectionId: string, reason: RevokeReason, at: Date): Promise<boolean>;
  /**
   * Revokes every live connection of the user, and deletes their codes not yet traded, so none can
   * become a connection afterwards; how many connections.
   */
  revokeAll(userId: string, reason: RevokeReason, at: Date): Promise<number>;
}
