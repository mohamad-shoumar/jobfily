import type { Database } from '../../../database/database.js';
import { userScoped } from '../../../database/user-scope.js';
import type { RevokeReason } from '../application/ports/authorization-store.js';
import type { Connection, Connections } from '../application/ports/connections.js';

/**
 * The user's own connections (grants), on userScoped: every query filters on the user (data rule 7),
 * so another user's connection is never read or revoked, only not found.
 */
export class KyselyConnections implements Connections {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async list(userId: string, now: Date): Promise<Connection[]> {
    const rows = await this.db
      .selectFrom('mcp_grants as g')
      .innerJoin('mcp_clients as c', 'c.id', 'g.client_id')
      .select((eb) => [
        'g.id',
        'g.client_id',
        'c.kind',
        'c.name',
        'g.scopes',
        'g.created_at',
        // Live while one token can still be used: an access token, or a refresh token not yet used
        // (a used one only revokes the connection if it comes back).
        eb
          .exists(
            eb
              .selectFrom('mcp_tokens as t')
              .select('t.grant_id')
              .whereRef('t.grant_id', '=', 'g.id')
              .where('t.expires_at', '>', now)
              .where('t.used_at', 'is', null),
          )
          .as('live'),
      ])
      .where('g.user_id', '=', userId)
      .where('g.revoked_at', 'is', null)
      .orderBy('g.created_at', 'desc')
      .orderBy('g.id', 'desc')
      .execute();
    return rows.map((r) => ({
      id: r.id,
      clientId: r.client_id,
      clientKind: r.kind,
      clientName: r.name,
      scopes: r.scopes,
      connectedAt: r.created_at,
      expired: !r.live,
    }));
  }

  async revoke(
    userId: string,
    connectionId: string,
    reason: RevokeReason,
    at: Date,
  ): Promise<boolean> {
    const row = await this.db
      .updateTable('mcp_grants')
      .set({ revoked_at: at, revoked_reason: reason })
      .where('user_id', '=', userId)
      .where('id', '=', connectionId)
      .where('revoked_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async revokeAll(userId: string, reason: RevokeReason, at: Date): Promise<number> {
    return this.db.transaction().execute(async (trx) => {
      // A code approved but not yet traded would otherwise become a new connection afterwards.
      await trx
        .deleteFrom('mcp_authorization_codes')
        .where('user_id', '=', userId)
        .where('used_at', 'is', null)
        .execute();
      const rows = await trx
        .updateTable('mcp_grants')
        .set({ revoked_at: at, revoked_reason: reason })
        .where('user_id', '=', userId)
        .where('revoked_at', 'is', null)
        .returning('id')
        .execute();
      return rows.length;
    });
  }
}
