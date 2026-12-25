import { addressToCount } from '../../../shared/client-address.js';
import type { Clock } from '../../../shared/clock.js';
import { normalizeEmail } from '../domain/email.js';
import type { RateLimitScope } from '../domain/providers.js';
import { EMAIL_LINK_LIMITS, overLimit, windowStart } from '../domain/rate-limit.js';
import { newEmailLink, sha256, splitEmailLinkToken, verifierMatches } from '../domain/secrets.js';
import type { MailSender } from './ports/mail-sender.js';
import type { SignedInUser, SignInStore } from './ports/sign-in-store.js';
import { startSession, type NewSession } from './sessions.js';

/** How long an email link works. The database refuses a longer one. */
export const EMAIL_LINK_TTL_MS = 15 * 60 * 1000;

/** The web page that posts the token; the token rides in the fragment, which no server ever sees. */
export const EMAIL_LINK_PATH = '/sign-in/email';

export type EmailLinkRequestResult =
  | { kind: 'sent' }
  | { kind: 'invalid_email' }
  | { kind: 'rate_limited'; retryAfterSeconds: number }
  /** The mail service did not take the email; the answer says only that, never its words. */
  | { kind: 'send_failed' };

/**
 * Sends a sign-in link. An email link signs in, or signs up an address that has no account yet, so
 * the answer is the same for every address: it never tells whether an account exists. Requests are
 * counted per IP first, then per address; an IP over its limit does not use up the address's limit.
 */
export class RequestEmailLink {
  constructor(
    private readonly store: SignInStore,
    private readonly mail: MailSender,
    private readonly clock: Clock,
    /** PUBLIC_BASE_URL, the web app's origin. */
    private readonly appOrigin: string,
  ) {}

  async execute(request: { email: unknown; ip: string }): Promise<EmailLinkRequestResult> {
    const email = normalizeEmail(request.email as string);
    if (!email) return { kind: 'invalid_email' };
    const now = this.clock.now();

    const keys: [RateLimitScope, string][] = [
      ['ip', addressToCount(request.ip)],
      ['email', email],
    ];
    for (const [scope, value] of keys) {
      const { max, windowMs } = EMAIL_LINK_LIMITS[scope];
      const start = windowStart(now, windowMs);
      const hits = await this.store.countRequest(scope, sha256(value), start);
      if (overLimit(hits, max)) {
        const left = start.getTime() + windowMs - now.getTime();
        return { kind: 'rate_limited', retryAfterSeconds: Math.ceil(left / 1000) };
      }
    }

    await this.store.pruneExpired(now);
    const link = newEmailLink();
    const expiresAt = new Date(now.getTime() + EMAIL_LINK_TTL_MS);
    await this.store.saveEmailLink({
      selector: link.selector,
      verifierHash: link.verifierHash,
      email,
      createdAt: now,
      expiresAt,
    });
    try {
      await this.mail.sendSignInLink(
        email,
        `${this.appOrigin}${EMAIL_LINK_PATH}#token=${link.token}`,
        expiresAt,
      );
    } catch {
      // The adapter logged what it may; the unsent link expires unused.
      return { kind: 'send_failed' };
    }
    return { kind: 'sent' };
  }
}

export type SignInResult =
  { kind: 'signed_in'; user: SignedInUser; session: NewSession } | { kind: 'invalid_link' };

/**
 * Signs in with a link's token: found by its selector, its verifier compared in constant time with
 * the stored hash, unused and unexpired, then marked used in one conditional write so two uses at
 * once cannot both win. Every failure is the same "invalid_link".
 */
export class SignInWithEmailLink {
  constructor(
    private readonly store: SignInStore,
    private readonly clock: Clock,
  ) {}

  async execute(token: unknown): Promise<SignInResult> {
    const invalid: SignInResult = { kind: 'invalid_link' };
    const parts = splitEmailLinkToken(token);
    if (!parts) return invalid;
    const link = await this.store.findEmailLink(parts.selector);
    if (!link || !verifierMatches(parts.verifier, link.verifierHash)) return invalid;
    const now = this.clock.now();
    if (link.usedAt !== null || now.getTime() >= link.expiresAt.getTime()) return invalid;
    if (!(await this.store.useEmailLink(link.id, now))) return invalid;

    const user = await this.store.userFor('email', link.email, link.email);
    return { kind: 'signed_in', user, session: await startSession(this.store, now, user.userId) };
  }
}
