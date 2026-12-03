import type { Database } from '../../../database/database.js';
import type { ClientMetadata } from '../domain/client-metadata.js';
import type { McpClients, StoredClient } from '../application/ports/mcp-clients.js';

/** The MCP clients on Postgres. Shared data with no user in it, so the plain handle. */
export class KyselyMcpClients implements McpClients {
  constructor(private readonly db: Database) {}

  async find(id: string): Promise<StoredClient | null> {
    const row = await this.db
      .selectFrom('mcp_clients')
      .select(['id', 'kind', 'name', 'uri', 'redirect_uris', 'refresh_after'])
      .where('id', '=', id)
      .executeTakeFirst();
    return row
      ? {
          id: row.id,
          kind: row.kind,
          name: row.name,
          uri: row.uri,
          redirectUris: row.redirect_uris,
          refreshAfter: row.refresh_after,
        }
      : null;
  }

  async register(id: string, client: ClientMetadata, at: Date): Promise<void> {
    await this.db
      .insertInto('mcp_clients')
      .values({
        id,
        kind: 'registered',
        name: client.name,
        uri: client.uri,
        redirect_uris: client.redirectUris,
        created_at: at,
        refresh_after: null,
      })
      .execute();
  }

  async saveDocument(
    id: string,
    client: ClientMetadata,
    refreshAfter: Date,
    at: Date,
  ): Promise<void> {
    const values = {
      kind: 'metadata_document' as const,
      name: client.name,
      uri: client.uri,
      redirect_uris: client.redirectUris,
      refresh_after: refreshAfter,
    };
    await this.db
      .insertInto('mcp_clients')
      .values({ id, created_at: at, ...values })
      .onConflict((oc) => oc.column('id').doUpdateSet(values))
      .execute();
  }

  async pruneUnused(registeredBefore: Date, documentsDueBefore: Date): Promise<number> {
    const result = await this.db
      .deleteFrom('mcp_clients')
      .where((eb) =>
        eb.or([
          eb.and([eb('kind', '=', 'registered'), eb('created_at', '<', registeredBefore)]),
          eb.and([
            eb('kind', '=', 'metadata_document'),
            eb('refresh_after', '<', documentsDueBefore),
          ]),
        ]),
      )
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('mcp_grants as g')
              .select('g.id')
              .whereRef('g.client_id', '=', 'mcp_clients.id'),
          ),
        ),
      )
      .executeTakeFirst();
    return Number(result.numDeletedRows);
  }
}
