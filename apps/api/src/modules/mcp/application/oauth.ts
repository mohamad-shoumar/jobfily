import { addressToCount } from '../../../shared/client-address.js';
import type { Clock } from '../../../shared/clock.js';
import {
  type AuthorizationParams,
  checkAuthorizationRequest,
  checkRedirectUri,
  redirectWith,
} from '../domain/authorization-request.js';
import { bearerToken } from '../domain/bearer.js';
import { sha256 } from '../domain/hash.js';
import { MCP_LIMITS, retryAfterSeconds, windowStart } from '../domain/limits.js';
import { loopbackOnly, redirectHost } from '../domain/redirect-uri.js';
import { type McpEndpoints, sameResource } from '../domain/resource.js';
import { type McpScope, SCOPE_DESCRIPTIONS, parseScope, scopeText } from '../domain/scopes.js';
import { judgeAccessToken, judgeRefreshToken } from '../domain/token-rules.js';
import {
  ACCESS_TOKEN_SECONDS,
  AUTHORIZATION_CODE_SECONDS,
  CONSENT_REQUEST_SECONDS,
  REFRESH_TOKEN_SECONDS,
  isSecretOf,
  newSecretOf,
  pkceMatches,
} from '../domain/tokens.js';
import type { ResolveClient } from './clients.js';
import type { AuthorizationStore, NewTokens } from './ports/authorization-store.js';
import type { ClientKind, McpClients } from './ports/mcp-clients.js';

const later = (now: Date, seconds: number) => new Date(now.getTime() + seconds * 1000);

/** One value of a form or query parameter: undefined when absent, null when repeated or not text. */
function one(params: Record<string, unknown>, name: string): string | undefined | null {
  const value = params[name];
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : null;
}

export type AuthorizationStart =
  /**
   * The request cannot be answered to the client: the user sees why (a fixed reason, never text from
   * the request), and nothing is redirected.
   */
  | { kind: 'error_page'; reason: 'client' | 'redirect_uri'; description: string }
  /** Where the browser goes: the consent page, or the client with an error. */
  | { kind: 'redirect'; url: string }
  /** Too many requests from this IP: nothing was fetched or kept. */
  | { kind: 'rate_limited'; retryAfterSeconds: number };

/**
 * GET /oauth/authorize. The client and its redirect URI are checked first; until both are trusted
 * nothing is sent to the redirect URI. Then the rest of the request; an error there goes back to the
 * client with its state and this issuer (RFC 9207). An accepted request is kept (by the hash of its
 * id) for 10 minutes, and the browser goes to the consent page, which needs a signed-in user.
 * Limited per client IP first (MCP_LIMITS.authorize).
 */
export class StartAuthorization {
  constructor(
    private readonly resolve: ResolveClient,
    private readonly store: AuthorizationStore,
    private readonly endpoints: McpEndpoints,
    private readonly clock: Clock,
  ) {}

  async execute(params: AuthorizationParams, ip: string): Promise<AuthorizationStart> {
    // Counted before the client is resolved, so a refused request fetches no metadata document.
    const now = this.clock.now();
    const limit = MCP_LIMITS.authorize;
    const hits = await this.store.count(
      'authorize',
      sha256(addressToCount(ip)),
      windowStart(now, limit.windowMs),
    );
    if (hits > limit.max)
      return { kind: 'rate_limited', retryAfterSeconds: retryAfterSeconds(now, limit.windowMs) };

    const client = await this.resolve.execute(one(params, 'client_id'));
    if (!client.ok)
      return { kind: 'error_page', reason: 'client', description: client.description };
    const redirect = checkRedirectUri(params, client.client.redirectUris);
    if (!redirect.ok)
      return { kind: 'error_page', reason: 'redirect_uri', description: redirect.description };

    const checked = checkAuthorizationRequest(params, this.endpoints.resource);
    if (!checked.ok)
      return {
        kind: 'redirect',
        url: redirectWith(redirect.redirectUri, {
          error: checked.error,
          error_description: checked.description,
          state: checked.state,
          iss: this.endpoints.issuer,
        }),
      };

    const id = newSecretOf('consent');
    await this.store.saveRequest(sha256(id), {
      clientId: client.client.id,
      redirectUri: redirect.redirectUri,
      ...checked.request,
      createdAt: now,
      expiresAt: later(now, CONSENT_REQUEST_SECONDS),
    });
    const consent = new URL(this.endpoints.consentPage);
    consent.searchParams.set('request', id);
    return { kind: 'redirect', url: consent.toString() };
  }
}

/** What the consent page shows: who asks, where the code goes, and what each scope allows. */
export interface ConsentView {
  client: {
    id: string;
    kind: ClientKind;
    /** The name the client gave; null when none. */
    name: string | null;
    uri: string | null;
    /** A metadata document client's domain, which this server read the document from; null otherwise. */
    domain: string | null;
  };
  redirectUri: string;
  /** The host the code is sent to (the MCP spec requires the consent page to show it). */
  redirectHost: string;
  /** Every redirect URI the client has is this computer: anything on it could pose as the client. */
  loopbackOnly: boolean;
  scopes: { scope: McpScope; description: string }[];
}

/** GET /oauth/requests/:id: the pending request, for the consent page. Null when gone or made up. */
export class GetConsent {
  constructor(
    private readonly store: AuthorizationStore,
    private readonly clients: McpClients,
    private readonly clock: Clock,
  ) {}

  async execute(requestId: string): Promise<ConsentView | null> {
    if (!isSecretOf('consent', requestId)) return null;
    const request = await this.store.findRequest(sha256(requestId), this.clock.now());
    if (!request) return null;
    const client = await this.clients.find(request.clientId);
    if (!client) return null;
    return {
      client: {
        id: client.id,
        kind: client.kind,
        name: client.name,
        uri: client.uri,
        domain: client.kind === 'metadata_document' ? new URL(client.id).hostname : null,
      },
      redirectUri: request.redirectUri,
      redirectHost: redirectHost(request.redirectUri),
      loopbackOnly: loopbackOnly(client.redirectUris),
      scopes: request.scopes.map((scope) => ({ scope, description: SCOPE_DESCRIPTIONS[scope] })),
    };
  }
}

/**
 * The signed-in user's answer on the consent page. Each request is answered once. Approving makes a
 * code bound to the user, the client, the redirect URI, the PKCE challenge, the scopes and the
 * resource, good for one minute; denying sends access_denied.
 */
export class AnswerConsent {
  constructor(
    private readonly store: AuthorizationStore,
    private readonly issuer: string,
    private readonly clock: Clock,
  ) {}

  async approve(userId: string, requestId: string): Promise<{ redirectTo: string } | null> {
    if (!isSecretOf('consent', requestId)) return null;
    const now = this.clock.now();
    const request = await this.store.takeRequest(sha256(requestId), now);
    if (!request) return null;
    const code = newSecretOf('code');
    await this.store.saveCode(sha256(code), {
      userId,
      clientId: request.clientId,
      redirectUri: request.redirectUri,
      codeChallenge: request.codeChallenge,
      scopes: request.scopes,
      resource: request.resource,
      createdAt: now,
      expiresAt: later(now, AUTHORIZATION_CODE_SECONDS),
    });
    return {
      redirectTo: redirectWith(request.redirectUri, {
        code,
        state: request.state,
        iss: this.issuer,
      }),
    };
  }

  async deny(requestId: string): Promise<{ redirectTo: string } | null> {
    if (!isSecretOf('consent', requestId)) return null;
    const request = await this.store.takeRequest(sha256(requestId), this.clock.now());
    if (!request) return null;
    return {
      redirectTo: redirectWith(request.redirectUri, {
        error: 'access_denied',
        error_description: 'The user denied access',
        state: request.state,
        iss: this.issuer,
      }),
    };
  }
}

/** A successful token response (RFC 6749 section 5.1). */
export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

export type TokenError =
  | 'invalid_request'
  | 'invalid_grant'
  | 'invalid_scope'
  | 'invalid_target'
  | 'unsupported_grant_type';

export type TokenResult =
  | { ok: true; body: TokenResponse }
  | { ok: false; status: 400; error: TokenError; description: string };

/**
 * POST /oauth/token: the authorization code grant (with PKCE) and the refresh token grant. Clients
 * are public, so the client is the `client_id` it sends; a code or refresh token issued to another
 * client is refused. Codes are single use: a second use revokes what the first gave. Refresh tokens
 * rotate, and a used one coming back revokes the whole connection.
 */
export class IssueTokens {
  constructor(
    private readonly store: AuthorizationStore,
    private readonly endpoints: McpEndpoints,
    private readonly clock: Clock,
  ) {}

  async execute(form: Record<string, unknown>): Promise<TokenResult> {
    for (const name of [
      'grant_type',
      'code',
      'code_verifier',
      'client_id',
      'redirect_uri',
      'refresh_token',
      'scope',
      'resource',
    ])
      if (one(form, name) === null) return fail('invalid_request', `${name} must be given once`);
    const clientId = one(form, 'client_id');
    const grantType = one(form, 'grant_type');
    if (grantType !== 'authorization_code' && grantType !== 'refresh_token')
      return fail(
        'unsupported_grant_type',
        'grant_type must be authorization_code or refresh_token',
      );
    if (clientId === undefined) return fail('invalid_request', 'client_id is missing');
    return grantType === 'authorization_code'
      ? this.fromCode(form, clientId!)
      : this.fromRefreshToken(form, clientId!);
  }

  private newTokens(now: Date): { tokens: NewTokens; access: string; refresh: string } {
    const access = newSecretOf('access');
    const refresh = newSecretOf('refresh');
    return {
      access,
      refresh,
      tokens: {
        accessHash: sha256(access),
        accessExpiresAt: later(now, ACCESS_TOKEN_SECONDS),
        refreshHash: sha256(refresh),
        refreshExpiresAt: later(now, REFRESH_TOKEN_SECONDS),
        createdAt: now,
      },
    };
  }

  private async fromCode(form: Record<string, unknown>, clientId: string): Promise<TokenResult> {
    const code = one(form, 'code');
    if (!isSecretOf('code', code)) return fail('invalid_grant', 'the code is not valid');
    const now = this.clock.now();
    const stored = await this.store.findCode(sha256(code));
    if (!stored) return fail('invalid_grant', 'the code is not valid');
    if (stored.usedAt !== null) {
      if (stored.grantId !== null) await this.store.revokeGrant(stored.grantId, 'code_reuse', now);
      return fail('invalid_grant', 'the code was used already');
    }
    if (stored.expiresAt <= now) return fail('invalid_grant', 'the code expired');
    if (stored.clientId !== clientId)
      return fail('invalid_grant', 'the code was issued to another client');
    if (one(form, 'redirect_uri') !== stored.redirectUri)
      return fail('invalid_grant', 'redirect_uri differs from the authorization request');
    const resource = one(form, 'resource');
    if (typeof resource === 'string' && !sameResource(resource, stored.resource))
      return fail('invalid_target', `resource must be this server: ${this.endpoints.resource}`);
    if (!pkceMatches(one(form, 'code_verifier'), stored.codeChallenge))
      return fail('invalid_grant', 'code_verifier does not match the code challenge');

    const issued = this.newTokens(now);
    const grantId = await this.store.redeemCode(sha256(code), issued.tokens, now);
    if (grantId === null) {
      // Another request traded this code between the read and the write: a reuse, like the one above.
      const raced = await this.store.findCode(sha256(code));
      if (raced?.grantId) await this.store.revokeGrant(raced.grantId, 'code_reuse', now);
      return fail('invalid_grant', 'the code was used already');
    }
    return answer(issued, stored.scopes);
  }

  private async fromRefreshToken(
    form: Record<string, unknown>,
    clientId: string,
  ): Promise<TokenResult> {
    const token = one(form, 'refresh_token');
    if (!isSecretOf('refresh', token))
      return fail('invalid_grant', 'the refresh token is not valid');
    const now = this.clock.now();
    const found = await this.store.findRefreshToken(sha256(token));
    if (!found) return fail('invalid_grant', 'the refresh token is not valid');
    const { grant } = found;
    const verdict = judgeRefreshToken(
      {
        usedAt: found.usedAt,
        expiresAt: found.expiresAt,
        revokedAt: grant.revokedAt,
        clientId: grant.clientId,
      },
      clientId,
      now,
    );
    if (verdict === 'reused') {
      await this.store.revokeGrant(grant.id, 'refresh_reuse', now);
      return fail('invalid_grant', 'the refresh token was used already; the connection is revoked');
    }
    if (verdict !== 'rotate') return fail('invalid_grant', `the refresh token is ${verdict}`);

    const asked = one(form, 'scope');
    if (typeof asked === 'string') {
      const scope = parseScope(asked);
      if (!scope.ok || !scope.scopes.every((s) => grant.scopes.includes(s)))
        return fail('invalid_scope', 'a refresh cannot add scopes the user did not grant');
    }
    const resource = one(form, 'resource');
    if (typeof resource === 'string' && !sameResource(resource, grant.resource))
      return fail('invalid_target', `resource must be this server: ${this.endpoints.resource}`);

    const issued = this.newTokens(now);
    if (!(await this.store.rotateRefreshToken(sha256(token), grant.id, issued.tokens, now))) {
      // Another request used this refresh token between the read and the write: a reuse.
      await this.store.revokeGrant(grant.id, 'refresh_reuse', now);
      return fail('invalid_grant', 'the refresh token was used already; the connection is revoked');
    }
    return answer(issued, grant.scopes);
  }
}

const fail = (error: TokenError, description: string): TokenResult => ({
  ok: false,
  status: 400,
  error,
  description,
});

const answer = (
  issued: { access: string; refresh: string },
  scopes: readonly string[],
): TokenResult => ({
  ok: true,
  body: {
    access_token: issued.access,
    token_type: 'Bearer',
    expires_in: ACCESS_TOKEN_SECONDS,
    refresh_token: issued.refresh,
    scope: scopeText(scopes),
  },
});

/**
 * POST /oauth/revoke (RFC 7009): an access or refresh token the client holds. The connection it
 * belongs to is revoked, when the token was issued to the client that sends it. The answer is the
 * same whatever happened, so it tells nothing about a token.
 */
export class RevokeToken {
  constructor(
    private readonly store: AuthorizationStore,
    private readonly clock: Clock,
  ) {}

  async execute(form: Record<string, unknown>): Promise<void> {
    const token = one(form, 'token');
    const clientId = one(form, 'client_id');
    if (typeof token !== 'string' || typeof clientId !== 'string') return;
    const found = isSecretOf('access', token)
      ? await this.store.findAccessToken(sha256(token))
      : isSecretOf('refresh', token)
        ? await this.store.findRefreshToken(sha256(token))
        : null;
    if (found && found.grant.clientId === clientId)
      await this.store.revokeGrant(found.grant.id, 'token_revoked', this.clock.now());
  }
}

/** Who a valid access token acts for: the user, the client, the connection, and what it may do. */
export interface Principal {
  userId: string;
  clientId: string;
  connectionId: string;
  scopes: McpScope[];
}

export type BearerCheck =
  | { ok: true; principal: Principal }
  | { ok: false; reason: 'missing' | 'invalid' | 'expired' | 'revoked' | 'wrong_resource' };

/**
 * The bearer token of a request to /mcp: an access token of this server, found by its hash,
 * unexpired, its connection live, and issued for this resource. The user is always the token's.
 */
export class AuthenticateBearer {
  constructor(
    private readonly store: AuthorizationStore,
    private readonly resource: string,
    private readonly clock: Clock,
  ) {}

  async execute(authorization: unknown): Promise<BearerCheck> {
    const token = bearerToken(authorization);
    if (token === null) return { ok: false, reason: 'missing' };
    if (!isSecretOf('access', token)) return { ok: false, reason: 'invalid' };
    const found = await this.store.findAccessToken(sha256(token));
    if (!found) return { ok: false, reason: 'invalid' };
    const verdict = judgeAccessToken(
      {
        expiresAt: found.expiresAt,
        revokedAt: found.grant.revokedAt,
        resource: found.grant.resource,
      },
      this.resource,
      this.clock.now(),
    );
    if (verdict !== 'ok') return { ok: false, reason: verdict };
    const { grant } = found;
    return {
      ok: true,
      principal: {
        userId: grant.userId,
        clientId: grant.clientId,
        connectionId: grant.id,
        scopes: grant.scopes,
      },
    };
  }
}

/**
 * The per-connection rate limit on /mcp: counted per grant, so rotating tokens does not reset it, and
 * per message, so a batch of 100 counts as 100.
 */
export class CountConnectionRequest {
  constructor(
    private readonly store: AuthorizationStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    connectionId: string,
    messages = 1,
  ): Promise<{ ok: true } | { ok: false; retryAfterSeconds: number }> {
    const now = this.clock.now();
    const limit = MCP_LIMITS.connection;
    const hits = await this.store.count(
      'connection',
      sha256(connectionId),
      windowStart(now, limit.windowMs),
      messages,
    );
    return hits > limit.max
      ? { ok: false, retryAfterSeconds: retryAfterSeconds(now, limit.windowMs) }
      : { ok: true };
  }
}
