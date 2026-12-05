import type { Clock } from '../../../shared/clock.js';
import type { Connection, Connections } from './ports/connections.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The assistants the signed-in user connected, newest first, each marked expired or not. */
export class ListConnections {
  constructor(
    private readonly connections: Connections,
    private readonly clock: Clock,
  ) {}

  execute(userId: string): Promise<Connection[]> {
    return this.connections.list(userId, this.clock.now());
  }
}

/**
 * Disconnects one of the user's assistants: every token of that connection stops working at once.
 * Another user's connection is "not_found", exactly like one that does not exist (eval 13).
 */
export class DisconnectConnection {
  constructor(
    private readonly connections: Connections,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, connectionId: string): Promise<'revoked' | 'not_found'> {
    if (!UUID.test(connectionId)) return 'not_found';
    return (await this.connections.revoke(userId, connectionId, 'user', this.clock.now()))
      ? 'revoked'
      : 'not_found';
  }
}
