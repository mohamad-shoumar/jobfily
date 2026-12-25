import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type {
  AuthorizationStore,
  FoundToken,
  LimitScope,
  NewCode,
  NewTokens,
  PendingRequest,
  RevokeReason,
  StoredCode,
} from '../application/ports/authorization-store.js';
import type { TokenKind } from '../domain/vocabulary.js';

/** Rate-limit windows are kept a day, far longer than any window, then pruned. */
const KEEP_WINDOWS_MS = 24 * 60 * 60 * 1000;

/**
 * The authorization server's store on Postgres. It finds who holds a secret (a consent request, a
 * code or a token, by its SHA-256) before any user id is known, so it runs on the plain database
 * handle: with identity's sign-in store, one of the two documented exceptions to the per-user guard
 * (data rule 7). The user's own reads and changes go through KyselyConnections, on userScoped.
 */
export class KyselyAuthorizationStore implements AuthorizationStore {
  constructor(private readonly db: Database) {}

  async saveRequest(idHash: Buffer, request: PendingRequest): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      // Requests no one answered are cleared here, so the table stays small.
      await trx
        .deleteFrom('mcp_authorization_requests')
        .where('expires_at', '<=', request.createdAt)
        .execute();
      await trx
        .insertInto('mcp_authorization_requests')
        .values({
          id_hash: idHash,
          client_id: request.clientId,
          redirect_uri: request.redirectUri,
          code_challenge: request.codeChallenge,
          scopes: request.scopes,
          resource: request.resource,
          state: request.state,
          created_at: request.createdAt,
          expires_at: request.expiresAt,
        })
        .execute();
    });
  }

  async findRequest(idHash: Buffer, now: Date): Promise<PendingRequest | null> {
    const row = await this.db
      .selectFrom('mcp_authorization_requests')
      .selectAll()
      .where('id_hash', '=', idHash)
      .where('expires_at', '>', now)
      .executeTakeFirst();
    return row ? pending(row) : null;
  }

  async takeRequest(idHash: Buffer, now: Date): Promise<PendingRequest | null> {
    const row = await this.db
      .deleteFrom('mcp_authorization_requests')
      .where('id_hash', '=', idHash)
      .where('expires_at', '>', now)
      .returningAll()
      .executeTakeFirst();
    return row ? pending(row) : null;
  }

  async saveCode(codeHash: Buffer, code: NewCode): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      // Expired codes, used or not, can no longer be traded or recognised as reused: cleared here.
      await trx
        .deleteFrom('mcp_authorization_codes')
        .where('expires_at', '<=', code.createdAt)
        .execute();
      await trx
        .insertInto('mcp_authorization_codes')
        .values({
          code_hash: codeHash,
          user_id: code.userId,
          client_id: code.clientId,
          redirect_uri: code.redirectUri,
          code_challenge: code.codeChallenge,
          scopes: code.scopes,
          resource: code.resource,
          created_at: code.createdAt,
          expires_at: code.expiresAt,
        })
        .execute();
    });
  }

  async findCode(codeHash: Buffer): Promise<StoredCode | null> {
    const row = await this.db
      .selectFrom('mcp_authorization_codes')
      .selectAll()
      .where('code_hash', '=', codeHash)
      .executeTakeFirst();
    return row
      ? {
          userId: row.user_id,
          clientId: row.client_id,
          redirectUri: row.redirect_uri,
          codeChallenge: row.code_challenge,
          scopes: row.scopes,
          resource: row.resource,
          createdAt: row.created_at,
          expiresAt: row.expires_at,
          usedAt: row.used_at,
          grantId: row.grant_id,
        }
      : null;
  }

  async redeemCode(codeHash: Buffer, tokens: NewTokens, now: Date): Promise<string | null> {
    return this.db.transaction().execute(async (trx) => {
      // One conditional update: of two trades at once, only one finds the code unused.
      const code = await trx
        .updateTable('mcp_authorization_codes')
        .set({ used_at: now })
        .where('code_hash', '=', codeHash)
        .where('used_at', 'is', null)
        .where('expires_at', '>', now)
        .returning(['user_id', 'client_id', 'scopes', 'resource'])
        .executeTakeFirst();
      if (!code) return null;
      const grant = await trx
        .insertInto('mcp_grants')
        .values({
          user_id: code.user_id,
          client_id: code.client_id,
          scopes: code.scopes,
          resource: code.resource,
          created_at: now,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .updateTable('mcp_authorization_codes')
        .set({ grant_id: grant.id })
        .where('code_hash', '=', codeHash)
        .execute();
      await insertTokens(trx, grant.id, tokens);
      return grant.id;
    });
  }

  findAccessToken(hash: Buffer): Promise<FoundToken | null> {
    return this.findToken(hash, 'access');
  }

  findRefreshToken(hash: Buffer): Promise<FoundToken | null> {
    return this.findToken(hash, 'refresh');
  }

  private async findToken(hash: Buffer, kind: TokenKind): Promise<FoundToken | null> {
    const row = await this.db
      .selectFrom('mcp_tokens as t')
      .innerJoin('mcp_grants as g', 'g.id', 't.grant_id')
      .select([
        't.expires_at',
        't.used_at',
        'g.id',
        'g.user_id',
        'g.client_id',
        'g.scopes',
        'g.resource',
        'g.revoked_at',
      ])
      .where('t.token_hash', '=', hash)
      .where('t.kind', '=', kind)
      .executeTakeFirst();
    return row
      ? {
          grant: {
            id: row.id,
            userId: row.user_id,
            clientId: row.client_id,
            scopes: row.scopes,
            resource: row.resource,
            revokedAt: row.revoked_at,
          },
          expiresAt: row.expires_at,
          usedAt: row.used_at,
        }
      : null;
  }

  async rotateRefreshToken(
    oldHash: Buffer,
    grantId: string,
    tokens: NewTokens,
    now: Date,
  ): Promise<boolean> {
    return this.db.transaction().execute(async (trx) => {
      const used = await trx
        .updateTable('mcp_tokens')
        .set({ used_at: now })
        .where('token_hash', '=', oldHash)
        .where('kind', '=', 'refresh')
        .where('grant_id', '=', grantId)
        .where('used_at', 'is', null)
        .returning('token_hash')
        .executeTakeFirst();
      if (!used) return false;
      // The connection's expired tokens are cleared here; a used refresh token stays until it expires.
      await trx
        .deleteFrom('mcp_tokens')
        .where('grant_id', '=', grantId)
        .where('expires_at', '<=', now)
        .execute();
      await insertTokens(trx, grantId, tokens);
      return true;
    });
  }

  async revokeGrant(grantId: string, reason: RevokeReason, now: Date): Promise<boolean> {
    const row = await this.db
      .updateTable('mcp_grants')
      .set({ revoked_at: now, revoked_reason: reason })
      .where('id', '=', grantId)
      .where('revoked_at', 'is', null)
      .returning('id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async count(scope: LimitScope, keyHash: Buffer, windowStart: Date, by = 1): Promise<number> {
    // One statement: concurrent requests each add one and each read their own count.
    const row = await this.db
      .insertInto('mcp_rate_limits')
      .values({ scope, key_hash: keyHash, window_start: windowStart, hits: by })
      .onConflict((oc) =>
        oc
          .columns(['scope', 'key_hash', 'window_start'])
          .doUpdateSet({ hits: sql<number>`mcp_rate_limits.hits + ${by}::int` }),
      )
      .returning('hits')
      .executeTakeFirstOrThrow();
    // A window's first request clears the windows over a day old (data rule 3: no write per request).
    if (row.hits === by)
      await this.db
        .deleteFrom('mcp_rate_limits')
        .where('window_start', '<', new Date(windowStart.getTime() - KEEP_WINDOWS_MS))
        .execute();
    return row.hits;
  }
}

function pending(row: {
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  scopes: PendingRequest['scopes'];
  resource: string;
  state: string | null;
  created_at: Date;
  expires_at: Date;
}): PendingRequest {
  return {
    clientId: row.client_id,
    redirectUri: row.redirect_uri,
    codeChallenge: row.code_challenge,
    scopes: row.scopes,
    resource: row.resource,
    state: row.state,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
  };
}

async function insertTokens(trx: Database, grantId: string, tokens: NewTokens): Promise<void> {
  await trx
    .insertInto('mcp_tokens')
    .values([
      {
        token_hash: tokens.accessHash,
        grant_id: grantId,
        kind: 'access',
        created_at: tokens.createdAt,
        expires_at: tokens.accessExpiresAt,
      },
      {
        token_hash: tokens.refreshHash,
        grant_id: grantId,
        kind: 'refresh',
        created_at: tokens.createdAt,
        expires_at: tokens.refreshExpiresAt,
      },
    ])
    .execute();
}
