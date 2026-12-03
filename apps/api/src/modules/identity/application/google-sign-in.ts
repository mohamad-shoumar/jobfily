import { timingSafeEqual } from 'node:crypto';
import type { Clock } from '../../../shared/clock.js';
import { keyIdOf, verifyIdToken, type IdTokenRefusal } from '../domain/id-token.js';
import { newPkce } from '../domain/pkce.js';
import { newSecret, sha256 } from '../domain/secrets.js';
import type { OidcProvider } from './ports/oidc-provider.js';
import type { SignedInUser, SignInStore } from './ports/sign-in-store.js';
import { startSession, type NewSession } from './sessions.js';

/** How long a started Google sign-in may take. The database refuses a longer one. */
export const GOOGLE_ATTEMPT_TTL_MS = 10 * 60 * 1000;
/** Google's codes are about 100 characters; anything much longer is not one. */
const MAX_CODE_LENGTH = 2048;

/**
 * Starts "Continue with Google": a fresh state, nonce and PKCE verifier, stored server-side (the state
 * only as a hash). The state is also returned for a short-lived httpOnly cookie, so the callback can
 * check the browser that finishes the sign-in is the one that started it.
 */
export class StartGoogleSignIn {
  constructor(
    private readonly store: SignInStore,
    private readonly provider: OidcProvider,
    private readonly clock: Clock,
    private readonly redirectUri: string,
  ) {}

  async execute(): Promise<{ redirectTo: string; state: string; maxAgeSeconds: number }> {
    const now = this.clock.now();
    await this.store.pruneExpired(now);
    const state = newSecret();
    const nonce = newSecret();
    const pkce = newPkce();
    await this.store.saveGoogleAttempt({
      stateHash: sha256(state),
      nonce,
      codeVerifier: pkce.verifier,
      createdAt: now,
      expiresAt: new Date(now.getTime() + GOOGLE_ATTEMPT_TTL_MS),
    });
    const redirectTo = this.provider.authorizationUrl({
      state,
      nonce,
      codeChallenge: pkce.challenge,
      redirectUri: this.redirectUri,
    });
    return { redirectTo, state, maxAgeSeconds: GOOGLE_ATTEMPT_TTL_MS / 1000 };
  }
}

export type GoogleRefusal =
  | 'state_mismatch'
  | 'unknown_state'
  | 'expired_state'
  | 'no_code'
  | 'exchange_failed'
  | 'keys_unavailable'
  | IdTokenRefusal;

export type GoogleSignInResult =
  | { kind: 'signed_in'; user: SignedInUser; session: NewSession }
  | { kind: 'refused'; reason: GoogleRefusal };

/** Whether two values are the same non-empty string, compared in constant time. */
function sameSecret(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length === 0) return false;
  return timingSafeEqual(sha256(a), sha256(b));
}

/**
 * Finishes the sign-in on Google's redirect: the state in the URL must equal the browser's state
 * cookie; the stored attempt is taken (so it works once) and must be under 10 minutes old; the code is
 * traded server-side with the PKCE verifier; the ID token is verified here (signature, issuer,
 * audience, expiry, the stored nonce, a verified email). The Google subject names the account.
 */
export class FinishGoogleSignIn {
  constructor(
    private readonly store: SignInStore,
    private readonly provider: OidcProvider,
    private readonly clock: Clock,
    private readonly redirectUri: string,
  ) {}

  async execute(input: {
    code: unknown;
    state: unknown;
    stateCookie: unknown;
  }): Promise<GoogleSignInResult> {
    const refuse = (reason: GoogleRefusal): GoogleSignInResult => ({ kind: 'refused', reason });
    if (!sameSecret(input.state, input.stateCookie)) return refuse('state_mismatch');
    const attempt = await this.store.takeGoogleAttempt(sha256(input.state as string));
    if (!attempt) return refuse('unknown_state');
    const now = this.clock.now();
    if (now.getTime() >= attempt.expiresAt.getTime()) return refuse('expired_state');
    const { code } = input;
    if (typeof code !== 'string' || code.length === 0 || code.length > MAX_CODE_LENGTH)
      return refuse('no_code');

    let idToken: string;
    try {
      ({ idToken } = await this.provider.exchangeCode({
        code,
        codeVerifier: attempt.codeVerifier,
        redirectUri: this.redirectUri,
      }));
    } catch {
      return refuse('exchange_failed');
    }
    let keys;
    try {
      keys = await this.provider.signingKeys(keyIdOf(idToken));
    } catch {
      return refuse('keys_unavailable');
    }
    const verified = verifyIdToken(
      idToken,
      keys,
      { issuers: this.provider.issuers, audience: this.provider.clientId, nonce: attempt.nonce },
      now,
    );
    if (!verified.ok) return refuse(verified.reason);

    const user = await this.store.userFor('google', verified.subject, verified.email);
    return { kind: 'signed_in', user, session: await startSession(this.store, now, user.userId) };
  }
}
