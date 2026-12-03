import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type {
  GoogleAttempt,
  NewEmailLink,
  SignedInUser,
  SignInStore,
  StoredEmailLink,
  StoredSession,
} from '../application/ports/sign-in-store.js';
import type { RateLimitScope, SignInProvider } from '../domain/providers.js';
import type { SessionTimes } from '../domain/session-policy.js';

/** Rate-limit windows are kept a day, far longer than any window, then pruned. */
const KEEP_WINDOWS_MS = 24 * 60 * 60 * 1000;

/**
 * The sign-in store on Postgres. It finds who a user is (by link, Google subject or session token),
 * so it runs on the plain database handle: the one documented exception to the per-user guard.
 */
export class KyselySignInStore implements SignInStore {
  constructor(private readonly db: Database) {}

  async countRequest(scope: RateLimitScope, keyHash: Buffer, windowStart: Date): Promise<number> {
    // One statement: concurrent requests each add one and each read their own count.
    const row = await this.db
      .insertInto('sign_in_rate_limits')
      .values({ scope, key_hash: keyHash, window_start: windowStart, hits: 1 })
      .onConflict((oc) =>
        oc
          .columns(['scope', 'key_hash', 'window_start'])
          .doUpdateSet({ hits: sql<number>`sign_in_rate_limits.hits + 1` }),
      )
      .returning('hits')
      .executeTakeFirstOrThrow();
    return row.hits;
  }

  async saveEmailLink(link: NewEmailLink): Promise<void> {
    await this.db
      .insertInto('email_sign_in_tokens')
      .values({
        selector: link.selector,
        verifier_hash: link.verifierHash,
        email: link.email,
        created_at: link.createdAt,
        expires_at: link.expiresAt,
      })
      .execute();
  }

  async findEmailLink(selector: string): Promise<StoredEmailLink | null> {
    const row = await this.db
      .selectFrom('email_sign_in_tokens')
      .select(['id', 'email', 'verifier_hash', 'expires_at', 'used_at'])
      .where('selector', '=', selector)
      .executeTakeFirst();
    return row
      ? {
          id: row.id,
          email: row.email,
          verifierHash: row.verifier_hash,
          expiresAt: row.expires_at,
          usedAt: row.used_at,
        }
      : null;
  }

  async useEmailLink(id: string, now: Date): Promise<boolean> {
    const used = await this.db
      .updateTable('email_sign_in_tokens')
      .set({ used_at: now })
      .where('id', '=', id)
      .where('used_at', 'is', null)
      .where('expires_at', '>', now)
      .returning('id')
      .executeTakeFirst();
    return used !== undefined;
  }

  async saveGoogleAttempt(attempt: GoogleAttempt): Promise<void> {
    await this.db
      .insertInto('google_sign_in_attempts')
      .values({
        state_hash: attempt.stateHash,
        nonce: attempt.nonce,
        code_verifier: attempt.codeVerifier,
        created_at: attempt.createdAt,
        expires_at: attempt.expiresAt,
      })
      .execute();
  }

  async takeGoogleAttempt(stateHash: Buffer) {
    const row = await this.db
      .deleteFrom('google_sign_in_attempts')
      .where('state_hash', '=', stateHash)
      .returning(['nonce', 'code_verifier', 'expires_at'])
      .executeTakeFirst();
    return row
      ? { nonce: row.nonce, codeVerifier: row.code_verifier, expiresAt: row.expires_at }
      : null;
  }

  async userFor(provider: SignInProvider, subject: string, email: string): Promise<SignedInUser> {
    return this.db.transaction().execute(async (trx) => {
      const byIdentity = () =>
        trx
          .selectFrom('user_identities as i')
          .innerJoin('users as u', 'u.id', 'i.user_id')
          .select(['u.id as userId', 'u.email'])
          .where('i.provider', '=', provider)
          .where('i.subject', '=', subject)
          .executeTakeFirst();
      const known = await byIdentity();
      if (known) return known;

      // A racing first sign-in of the same address waits on the unique email, then finds its user.
      await trx
        .insertInto('users')
        .values({ email })
        .onConflict((oc) => oc.column('email').doNothing())
        .execute();
      const user = await trx
        .selectFrom('users')
        .select('id')
        .where('email', '=', email)
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('user_identities')
        .values({ user_id: user.id, provider, subject })
        .onConflict((oc) => oc.columns(['provider', 'subject']).doNothing())
        .execute();
      const joined = await byIdentity();
      if (!joined) throw new Error('identity missing right after it was written');
      return joined;
    });
  }

  async createSession(userId: string, tokenHash: Buffer, times: SessionTimes): Promise<string> {
    return this.db.transaction().execute(async (trx) => {
      // Sessions that can never sign in again are cleared here, so a user's rows stay few.
      await trx
        .deleteFrom('sessions')
        .where('user_id', '=', userId)
        .where((eb) =>
          eb.or([
            eb('revoked_at', 'is not', null),
            eb('expires_at', '<=', times.createdAt),
            eb('absolute_expires_at', '<=', times.createdAt),
          ]),
        )
        .execute();
      const row = await trx
        .insertInto('sessions')
        .values({
          user_id: userId,
          token_hash: tokenHash,
          created_at: times.createdAt,
          last_seen_at: times.lastSeenAt,
          expires_at: times.expiresAt,
          absolute_expires_at: times.absoluteExpiresAt,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      return row.id;
    });
  }

  async findSession(tokenHash: Buffer): Promise<StoredSession | null> {
    const row = await this.db
      .selectFrom('sessions')
      .select([
        'id',
        'user_id',
        'created_at',
        'last_seen_at',
        'expires_at',
        'absolute_expires_at',
        'revoked_at',
      ])
      .where('token_hash', '=', tokenHash)
      .executeTakeFirst();
    return row
      ? {
          id: row.id,
          userId: row.user_id,
          createdAt: row.created_at,
          lastSeenAt: row.last_seen_at,
          expiresAt: row.expires_at,
          absoluteExpiresAt: row.absolute_expires_at,
          revokedAt: row.revoked_at,
        }
      : null;
  }

  async touchSession(sessionId: string, times: { lastSeenAt: Date; expiresAt: Date }) {
    await this.db
      .updateTable('sessions')
      .set({ last_seen_at: times.lastSeenAt, expires_at: times.expiresAt })
      .where('id', '=', sessionId)
      .execute();
  }

  async pruneExpired(now: Date): Promise<void> {
    await this.db.deleteFrom('email_sign_in_tokens').where('expires_at', '<=', now).execute();
    await this.db.deleteFrom('google_sign_in_attempts').where('expires_at', '<=', now).execute();
    await this.db
      .deleteFrom('sign_in_rate_limits')
      .where('window_start', '<', new Date(now.getTime() - KEEP_WINDOWS_MS))
      .execute();
  }
}
