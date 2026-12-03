import type { Clock } from '../../../shared/clock.js';
import type { OidcProvider } from '../application/ports/oidc-provider.js';
import type { Jwk } from '../domain/id-token.js';
import { IdentityHttpClient } from './identity-http-client.js';

/** Where an OpenID Connect provider lives, and the hosts identity's HTTP client may ask. */
export interface GoogleEndpoints {
  /** Where the browser is sent; never fetched by the server. */
  authorization: string;
  token: string;
  jwks: string;
  issuers: string[];
  /** Origins the server asks: the token and key endpoints' hosts. */
  allowedOrigins: string[];
}

/** Google's endpoints, from https://accounts.google.com/.well-known/openid-configuration. */
export const GOOGLE_ENDPOINTS: GoogleEndpoints = {
  authorization: 'https://accounts.google.com/o/oauth2/v2/auth',
  token: 'https://oauth2.googleapis.com/token',
  jwks: 'https://www.googleapis.com/oauth2/v3/certs',
  issuers: ['https://accounts.google.com', 'accounts.google.com'],
  allowedOrigins: ['https://oauth2.googleapis.com', 'https://www.googleapis.com'],
};

/** Keys are kept as long as the provider's Cache-Control says, within these bounds. */
const MIN_KEYS_TTL_MS = 60_000;
const MAX_KEYS_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_KEYS_TTL_MS = 60 * 60 * 1000;

function maxAgeMs(cacheControl: string | null): number {
  const seconds = /(?:^|,)\s*max-age=(\d+)/i.exec(cacheControl ?? '')?.[1];
  if (seconds === undefined) return DEFAULT_KEYS_TTL_MS;
  return Math.min(MAX_KEYS_TTL_MS, Math.max(MIN_KEYS_TTL_MS, Number(seconds) * 1000));
}

function keysIn(body: unknown): Jwk[] {
  const keys = (body as { keys?: unknown } | null)?.keys;
  if (!Array.isArray(keys)) throw new Error('the key set has no keys list');
  return keys.filter(
    (k): k is Jwk => k !== null && typeof k === 'object' && typeof (k as Jwk).kty === 'string',
  );
}

/**
 * Google as an OpenID Connect provider: the authorization code flow, the code traded server-side
 * with the client secret and the PKCE verifier, and the signing keys fetched and cached.
 */
export class GoogleOidcProvider implements OidcProvider {
  readonly issuers: readonly string[];
  private readonly http: IdentityHttpClient;
  private cached: { keys: readonly Jwk[]; until: number } | null = null;

  constructor(
    readonly clientId: string,
    private readonly clientSecret: string,
    private readonly endpoints: GoogleEndpoints,
    private readonly clock: Clock,
  ) {
    this.issuers = endpoints.issuers;
    this.http = new IdentityHttpClient({ allowedOrigins: endpoints.allowedOrigins });
  }

  authorizationUrl(request: {
    state: string;
    nonce: string;
    codeChallenge: string;
    redirectUri: string;
  }): string {
    const url = new URL(this.endpoints.authorization);
    url.search = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: request.redirectUri,
      response_type: 'code',
      scope: 'openid email',
      state: request.state,
      nonce: request.nonce,
      code_challenge: request.codeChallenge,
      code_challenge_method: 'S256',
      prompt: 'select_account',
    }).toString();
    return url.toString();
  }

  async exchangeCode(request: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<{ idToken: string }> {
    const body = await this.http.postForm(this.endpoints.token, {
      grant_type: 'authorization_code',
      code: request.code,
      code_verifier: request.codeVerifier,
      redirect_uri: request.redirectUri,
      client_id: this.clientId,
      client_secret: this.clientSecret,
    });
    const idToken = (body as { id_token?: unknown } | null)?.id_token;
    if (typeof idToken !== 'string') throw new Error('the token answer has no id_token');
    return { idToken };
  }

  /**
   * The cached keys while they are fresh and hold the token's key id; otherwise fetched again, which
   * picks up a rotated key at once. The ID token comes from the token endpoint over TLS, never from
   * the browser, so no one else can make the server fetch keys.
   */
  async signingKeys(keyId: string | null): Promise<readonly Jwk[]> {
    const now = this.clock.now().getTime();
    const cached = this.cached;
    if (
      cached &&
      now < cached.until &&
      (keyId === null || cached.keys.some((k) => k.kid === keyId))
    )
      return cached.keys;
    const { body, cacheControl } = await this.http.getJson(this.endpoints.jwks);
    const keys = keysIn(body);
    this.cached = { keys, until: now + maxAgeMs(cacheControl) };
    return keys;
  }
}
