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
}

/** Port, per user (data rule 7): every method takes the user's id first and touches only their rows. */
export interface Connections {
  /** The user's live connections, newest first. */
  list(userId: string): Promise<Connection[]>;
  /** Revokes one of the user's live connections. False when the user has no such live connection. */
  revoke(userId: string, connectionId: string, reason: RevokeReason, at: Date): Promise<boolean>;
  /**
   * Revokes every live connection of the user, and deletes their codes not yet traded, so none can
   * become a connection afterwards; how many connections.
   */
  revokeAll(userId: string, reason: RevokeReason, at: Date): Promise<number>;
}
