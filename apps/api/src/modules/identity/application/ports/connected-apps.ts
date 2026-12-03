/**
 * Port, per user (data rule 7): the assistants the user connected over MCP (ADR 014). Logging out
 * everywhere disconnects them too, since each holds a way in.
 */
export interface ConnectedApps {
  /** Revokes every live connection of the user; how many. */
  disconnectAll(userId: string, at: Date): Promise<number>;
}
