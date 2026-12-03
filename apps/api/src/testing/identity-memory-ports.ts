import type { Jwk } from '../modules/identity/domain/id-token.js';
import type { RateLimitScope, SignInProvider } from '../modules/identity/domain/providers.js';
import type { SessionTimes } from '../modules/identity/domain/session-policy.js';
import type { Account, Accounts } from '../modules/identity/application/ports/accounts.js';
import type { MailSender } from '../modules/identity/application/ports/mail-sender.js';
import type { OidcProvider } from '../modules/identity/application/ports/oidc-provider.js';
import type { SessionSummary, Sessions } from '../modules/identity/application/ports/sessions.js';
import type {
  GoogleAttempt,
  NewEmailLink,
  SignedInUser,
  SignInStore,
  StoredEmailLink,
  StoredSession,
} from '../modules/identity/application/ports/sign-in-store.js';

// Small in-memory versions of identity's ports for use-case unit tests. The Postgres versions have
// their own integration tests (modules/identity/infrastructure/*.int.spec.ts) on real Postgres.

interface User {
  id: string;
  email: string;
  createdAt: Date;
}

/** One in-memory database for every identity port, so a test sees what each use case wrote. */
export class MemoryIdentity implements SignInStore, Accounts, Sessions {
  users: User[] = [];
  identities: { userId: string; provider: SignInProvider; subject: string }[] = [];
  sessions: StoredSession[] = [];
  emailLinks: (StoredEmailLink & { selector: string; createdAt: Date })[] = [];
  googleAttempts: GoogleAttempt[] = [];
  hits = new Map<string, number>();
  touches: { sessionId: string; lastSeenAt: Date; expiresAt: Date }[] = [];
  /** Session id by the hex of its token hash: the only form of the token kept. */
  tokenHashes = new Map<string, string>();
  private nextId = 1;

  constructor(private readonly now: () => Date = () => new Date(0)) {}

  private id(prefix: string): string {
    return `${prefix}-${this.nextId++}`;
  }

  async countRequest(scope: RateLimitScope, keyHash: Buffer, windowStart: Date): Promise<number> {
    const key = `${scope}|${keyHash.toString('hex')}|${windowStart.toISOString()}`;
    const hits = (this.hits.get(key) ?? 0) + 1;
    this.hits.set(key, hits);
    return hits;
  }

  async saveEmailLink(link: NewEmailLink): Promise<void> {
    this.emailLinks.push({ id: this.id('link'), usedAt: null, ...link });
  }

  async findEmailLink(selector: string): Promise<StoredEmailLink | null> {
    const link = this.emailLinks.find((l) => l.selector === selector);
    return link
      ? {
          id: link.id,
          email: link.email,
          verifierHash: link.verifierHash,
          expiresAt: link.expiresAt,
          usedAt: link.usedAt,
        }
      : null;
  }

  async useEmailLink(id: string, now: Date): Promise<boolean> {
    const link = this.emailLinks.find((l) => l.id === id);
    if (!link || link.usedAt !== null || now >= link.expiresAt) return false;
    link.usedAt = now;
    return true;
  }

  async saveGoogleAttempt(attempt: GoogleAttempt): Promise<void> {
    this.googleAttempts.push(attempt);
  }

  async takeGoogleAttempt(stateHash: Buffer) {
    const at = this.googleAttempts.findIndex((a) => a.stateHash.equals(stateHash));
    if (at === -1) return null;
    const [attempt] = this.googleAttempts.splice(at, 1);
    return {
      nonce: attempt!.nonce,
      codeVerifier: attempt!.codeVerifier,
      expiresAt: attempt!.expiresAt,
    };
  }

  async userFor(provider: SignInProvider, subject: string, email: string): Promise<SignedInUser> {
    const known = this.identities.find((i) => i.provider === provider && i.subject === subject);
    if (known) {
      const user = this.users.find((u) => u.id === known.userId)!;
      return { userId: user.id, email: user.email };
    }
    let user = this.users.find((u) => u.email === email);
    if (!user) {
      user = { id: this.id('user'), email, createdAt: this.now() };
      this.users.push(user);
    }
    this.identities.push({ userId: user.id, provider, subject });
    return { userId: user.id, email: user.email };
  }

  async createSession(userId: string, tokenHash: Buffer, times: SessionTimes): Promise<string> {
    const id = this.id('session');
    this.sessions.push({ id, userId, revokedAt: null, ...times });
    this.tokenHashes.set(tokenHash.toString('hex'), id);
    return id;
  }

  async findSession(tokenHash: Buffer): Promise<StoredSession | null> {
    const id = this.tokenHashes.get(tokenHash.toString('hex'));
    const found = this.sessions.find((s) => s.id === id);
    return found ? { ...found } : null;
  }

  async touchSession(sessionId: string, times: { lastSeenAt: Date; expiresAt: Date }) {
    this.touches.push({ sessionId, ...times });
    Object.assign(
      this.sessions.find((s) => s.id === sessionId)!,
      times,
    );
  }

  async pruneExpired(now: Date): Promise<void> {
    this.emailLinks = this.emailLinks.filter((l) => now < l.expiresAt);
    this.googleAttempts = this.googleAttempts.filter((a) => now < a.expiresAt);
  }

  async find(userId: string): Promise<Account | null> {
    const user = this.users.find((u) => u.id === userId);
    return user ? { ...user } : null;
  }

  async delete(userId: string): Promise<boolean> {
    const user = this.users.find((u) => u.id === userId);
    if (!user) return false;
    this.users = this.users.filter((u) => u.id !== userId);
    this.identities = this.identities.filter((i) => i.userId !== userId);
    this.sessions = this.sessions.filter((s) => s.userId !== userId);
    this.emailLinks = this.emailLinks.filter((l) => l.email !== user.email);
    return true;
  }

  async list(userId: string, now: Date): Promise<SessionSummary[]> {
    return this.sessions
      .filter((s) => s.userId === userId && s.revokedAt === null && now < s.expiresAt)
      .map(({ id, createdAt, lastSeenAt, expiresAt }) => ({
        id,
        createdAt,
        lastSeenAt,
        expiresAt,
      }));
  }

  async revoke(userId: string, sessionId: string, now: Date): Promise<boolean> {
    const session = this.sessions.find(
      (s) => s.id === sessionId && s.userId === userId && s.revokedAt === null,
    );
    if (!session) return false;
    session.revokedAt = now;
    return true;
  }

  async revokeAll(userId: string, now: Date): Promise<number> {
    const live = this.sessions.filter((s) => s.userId === userId && s.revokedAt === null);
    for (const session of live) session.revokedAt = now;
    return live.length;
  }
}

/** Keeps every email it was asked to send. */
export class MemoryMail implements MailSender {
  sent: { to: string; link: string; expiresAt: Date }[] = [];
  async sendSignInLink(to: string, link: string, expiresAt: Date): Promise<void> {
    this.sent.push({ to, link, expiresAt });
  }
}

/** An OIDC provider that answers with what the test gives it. */
export class ScriptedProvider implements OidcProvider {
  readonly clientId = 'client-123.apps.googleusercontent.com';
  readonly issuers = ['https://accounts.google.com', 'accounts.google.com'];
  exchanges: { code: string; codeVerifier: string; redirectUri: string }[] = [];
  keyRequests: (string | null)[] = [];

  constructor(
    public idToken: string | Error,
    public keys: readonly Jwk[] | Error,
  ) {}

  authorizationUrl(request: {
    state: string;
    nonce: string;
    codeChallenge: string;
    redirectUri: string;
  }): string {
    const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    url.searchParams.set('state', request.state);
    url.searchParams.set('nonce', request.nonce);
    url.searchParams.set('code_challenge', request.codeChallenge);
    url.searchParams.set('redirect_uri', request.redirectUri);
    return url.toString();
  }

  async exchangeCode(request: { code: string; codeVerifier: string; redirectUri: string }) {
    this.exchanges.push(request);
    if (this.idToken instanceof Error) throw this.idToken;
    return { idToken: this.idToken };
  }

  async signingKeys(keyId: string | null): Promise<readonly Jwk[]> {
    this.keyRequests.push(keyId);
    if (this.keys instanceof Error) throw this.keys;
    return this.keys;
  }
}
