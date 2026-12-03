import type { RateLimitScope, SignInProvider } from '../../domain/providers.js';
import type { SessionState, SessionTimes } from '../../domain/session-policy.js';

export interface NewEmailLink {
  selector: string;
  verifierHash: Buffer;
  email: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface StoredEmailLink {
  id: string;
  email: string;
  verifierHash: Buffer;
  expiresAt: Date;
  usedAt: Date | null;
}

export interface GoogleAttempt {
  stateHash: Buffer;
  nonce: string;
  codeVerifier: string;
  createdAt: Date;
  expiresAt: Date;
}

export interface StoredSession extends SessionState {
  id: string;
  userId: string;
}

export interface SignedInUser {
  userId: string;
  email: string;
}

/**
 * Port: what sign-in needs before it knows who the user is. It finds a user from a link, a Google
 * subject or a session token, so its queries cannot filter on a user id they do not have yet: it is
 * the one store outside the per-user pattern (data rule 7), and it never returns a user's data other
 * than the id and email of the user the caller just proved to be.
 */
export interface SignInStore {
  /** Counts one request in a rate-limit window and returns the window's count, atomically. */
  countRequest(scope: RateLimitScope, keyHash: Buffer, windowStart: Date): Promise<number>;

  saveEmailLink(link: NewEmailLink): Promise<void>;
  findEmailLink(selector: string): Promise<StoredEmailLink | null>;
  /** Marks a link used. False when it was already used or expired by `now` (a lost race). */
  useEmailLink(id: string, now: Date): Promise<boolean>;

  saveGoogleAttempt(attempt: GoogleAttempt): Promise<void>;
  /** Removes and returns an attempt by its state hash, so it can be used once; null when unknown. */
  takeGoogleAttempt(
    stateHash: Buffer,
  ): Promise<Pick<GoogleAttempt, 'nonce' | 'codeVerifier' | 'expiresAt'> | null>;

  /**
   * The user signed in by this provider and subject. A subject seen before keeps its user; a new one
   * joins the user with the same (verified) email, else a new user is made. Safe to run at once twice.
   */
  userFor(provider: SignInProvider, subject: string, email: string): Promise<SignedInUser>;

  /** Stores a new session (only its token's hash) and returns its id. */
  createSession(userId: string, tokenHash: Buffer, times: SessionTimes): Promise<string>;
  findSession(tokenHash: Buffer): Promise<StoredSession | null>;
  touchSession(sessionId: string, times: { lastSeenAt: Date; expiresAt: Date }): Promise<void>;

  /** Deletes expired email links and Google attempts, and rate-limit windows over a day old. */
  pruneExpired(now: Date): Promise<void>;
}
