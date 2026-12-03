import type { McpScope } from '../../domain/scopes.js';

/** An authorization request waiting for the user on the consent page. It has no user yet. */
export interface PendingRequest {
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: McpScope[];
  resource: string;
  state: string | null;
  createdAt: Date;
  expiresAt: Date;
}

/** An authorization code the user's approval made, bound to them, the client and the request. */
export interface NewCode {
  userId: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scopes: McpScope[];
  resource: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface StoredCode extends NewCode {
  /** When it was traded for tokens; null while unused. */
  usedAt: Date | null;
  /** The connection its trade made; null while unused. */
  grantId: string | null;
}

/** A pair of tokens to store: only their hashes. */
export interface NewTokens {
  accessHash: Buffer;
  accessExpiresAt: Date;
  refreshHash: Buffer;
  refreshExpiresAt: Date;
  createdAt: Date;
}

/** One user's connection to one client: a grant, and the family of tokens it issued. */
export interface Grant {
  id: string;
  userId: string;
  clientId: string;
  scopes: McpScope[];
  resource: string;
  revokedAt: Date | null;
}

export interface FoundToken {
  grant: Grant;
  expiresAt: Date;
  /** A refresh token's use; always null for an access token. */
  usedAt: Date | null;
}

/** Why a connection was revoked. */
export type RevokeReason =
  'user' | 'logout_everywhere' | 'refresh_reuse' | 'code_reuse' | 'token_revoked';

export type LimitScope = 'connection' | 'registration';

/**
 * Port: the authorization server's own store. It finds who holds a secret (a consent request, a code
 * or a token, each by its SHA-256) before any user id is known, so, like identity's sign-in store, it
 * is one of the documented exceptions to the per-user guard (data rule 7). Every write is one
 * conditional statement or one transaction, so two uses of one code or refresh token cannot both win.
 */
export interface AuthorizationStore {
  saveRequest(idHash: Buffer, request: PendingRequest): Promise<void>;
  /** A pending request that has not expired. */
  findRequest(idHash: Buffer, now: Date): Promise<PendingRequest | null>;
  /** Deletes the request and gives it back, once: the user's answer uses it up. */
  takeRequest(idHash: Buffer, now: Date): Promise<PendingRequest | null>;

  saveCode(codeHash: Buffer, code: NewCode): Promise<void>;
  /** The code, used or not; null when there is none. */
  findCode(codeHash: Buffer): Promise<StoredCode | null>;
  /**
   * Trades an unused, unexpired code for a new grant and its first tokens, in one transaction: false
   * when the code was used or expired meanwhile. The grant's id is given back.
   */
  redeemCode(codeHash: Buffer, tokens: NewTokens, now: Date): Promise<string | null>;

  findAccessToken(hash: Buffer): Promise<FoundToken | null>;
  findRefreshToken(hash: Buffer): Promise<FoundToken | null>;
  /**
   * Marks the refresh token used and stores the new pair, in one transaction; false when it was
   * already used (a concurrent refresh won).
   */
  rotateRefreshToken(
    oldHash: Buffer,
    grantId: string,
    tokens: NewTokens,
    now: Date,
  ): Promise<boolean>;
  /** Revokes the grant: every token it issued stops working. False when it was revoked already. */
  revokeGrant(grantId: string, reason: RevokeReason, now: Date): Promise<boolean>;

  /** Adds one to a rate-limit window and gives back its count (one atomic upsert). */
  count(scope: LimitScope, keyHash: Buffer, windowStart: Date): Promise<number>;
}
