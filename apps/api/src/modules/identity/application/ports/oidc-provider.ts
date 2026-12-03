import type { Jwk } from '../../domain/id-token.js';

/** Port: an OpenID Connect provider (Google), reached only through its allow-listed hosts. */
export interface OidcProvider {
  readonly clientId: string;
  /** The issuer spellings its ID tokens may carry. */
  readonly issuers: readonly string[];
  /** Where the browser is sent to sign in: authorization code flow with PKCE (S256). */
  authorizationUrl(request: {
    state: string;
    nonce: string;
    codeChallenge: string;
    redirectUri: string;
  }): string;
  /** Trades the code for an ID token, server to server, with our client secret and the PKCE verifier. */
  exchangeCode(request: {
    code: string;
    codeVerifier: string;
    redirectUri: string;
  }): Promise<{ idToken: string }>;
  /** The provider's signing keys; fetched again when `keyId` is not among the cached ones. */
  signingKeys(keyId: string | null): Promise<readonly Jwk[]>;
}
