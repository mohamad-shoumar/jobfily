import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { MemoryIdentity, MemoryMail } from '../../../testing/identity-memory-ports.js';
import { sha256 } from '../domain/secrets.js';
import { SESSION_IDLE_MS, SESSION_MAX_MS } from '../domain/session-policy.js';
import { EMAIL_LINK_TTL_MS, RequestEmailLink, SignInWithEmailLink } from './email-sign-in.js';

const NOW = new Date('2026-12-03T10:07:00Z');
const APP = 'https://app.example.com';
const MINUTE = 60_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);

/** The token in a sent link: everything after "#token=". */
const tokenIn = (link: string) => new URL(link).hash.replace(/^#token=/, '');

describe('email sign-in by magic link', () => {
  let store: MemoryIdentity;
  let mail: MemoryMail;
  const request = (email: string, ip = '203.0.113.7', now = NOW) =>
    new RequestEmailLink(store, mail, fixedClock(now), APP).execute({ email, ip });
  const signIn = (token: unknown, now = NOW) =>
    new SignInWithEmailLink(store, fixedClock(now)).execute(token);

  beforeEach(() => {
    store = new MemoryIdentity(() => NOW);
    mail = new MemoryMail();
  });

  describe('asking for a link', () => {
    it('sends one link to the normalized address, to the app page that posts it, valid 15 minutes', async () => {
      expect(EMAIL_LINK_TTL_MS).toBe(15 * MINUTE);
      expect(await request('  Ada@Example.com ')).toEqual({ kind: 'sent' });
      expect(mail.sent).toHaveLength(1);
      const [sent] = mail.sent;
      expect(sent!.to).toBe('ada@example.com');
      expect(sent!.expiresAt).toEqual(later(15 * MINUTE));
      expect(sent!.link).toMatch(
        /^https:\/\/app\.example\.com\/sign-in\/email#token=[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/,
      );
    });

    it('keeps only the selector and the hash of the secret half, never the token', async () => {
      await request('ada@example.com');
      const token = tokenIn(mail.sent[0]!.link);
      const [selector, verifier] = token.split('.');
      expect(store.emailLinks).toEqual([
        {
          id: expect.any(String),
          selector,
          verifierHash: sha256(verifier!),
          email: 'ada@example.com',
          createdAt: NOW,
          expiresAt: later(15 * MINUTE),
          usedAt: null,
        },
      ]);
      expect(JSON.stringify(store.emailLinks)).not.toContain(verifier);
    });

    it('answers the same for an address with an account and one without (no account is revealed)', async () => {
      await store.userFor('email', 'ada@example.com', 'ada@example.com');
      expect(await request('ada@example.com')).toEqual(await request('nobody@example.com'));
      expect(mail.sent.map((m) => m.to)).toEqual(['ada@example.com', 'nobody@example.com']);
    });

    it('a send that fails is "send_failed", never the mail service\'s own words', async () => {
      const failing = {
        sendSignInLink: async () => {
          throw new Error('provider says: mailbox ada@example.com is on a block list');
        },
      };
      const result = await new RequestEmailLink(store, failing, fixedClock(NOW), APP).execute({
        email: 'ada@example.com',
        ip: '203.0.113.7',
      });
      expect(result).toEqual({ kind: 'send_failed' });
    });

    it('refuses an address that is not one, sending nothing and counting nothing', async () => {
      expect(await request('not-an-email')).toEqual({ kind: 'invalid_email' });
      expect(mail.sent).toEqual([]);
      expect(store.hits.size).toBe(0);
    });

    it('a new request clears expired links, so the table does not grow', async () => {
      await request('ada@example.com');
      await request('grace@example.com', '203.0.113.7', later(15 * MINUTE));
      expect(store.emailLinks.map((l) => l.email)).toEqual(['grace@example.com']);
    });

    it('sends 5 links per address in 15 minutes, refuses the 6th, and tells when to try again', async () => {
      for (let i = 0; i < 5; i++)
        expect(await request('ada@example.com')).toEqual({ kind: 'sent' });
      // 10:07 is in the 10:00-10:15 window: 8 minutes left.
      expect(await request('ada@example.com')).toEqual({
        kind: 'rate_limited',
        retryAfterSeconds: 8 * 60,
      });
      expect(mail.sent).toHaveLength(5);
    });

    it('the address limit counts the address however it is typed', async () => {
      for (let i = 0; i < 5; i++) await request(i % 2 ? 'ADA@example.com' : ' ada@example.com');
      expect((await request('Ada@Example.com')).kind).toBe('rate_limited');
    });

    it('the address limit is per address: another address still gets its link', async () => {
      for (let i = 0; i < 6; i++) await request('ada@example.com');
      expect(await request('grace@example.com')).toEqual({ kind: 'sent' });
    });

    it('the address limit starts again in the next window', async () => {
      for (let i = 0; i < 6; i++) await request('ada@example.com');
      expect(
        await request('ada@example.com', '203.0.113.7', new Date('2026-12-03T10:15:00Z')),
      ).toEqual({ kind: 'sent' });
    });

    it('sends 30 links per IP in 15 minutes, to any addresses, and refuses the 31st', async () => {
      for (let i = 0; i < 30; i++)
        expect((await request(`user${i}@example.com`)).kind).toBe('sent');
      expect(await request('user30@example.com')).toEqual({
        kind: 'rate_limited',
        retryAfterSeconds: 8 * 60,
      });
      expect(await request('user30@example.com', '198.51.100.1')).toEqual({ kind: 'sent' });
    });

    it('an IP over its limit does not use up the address limit of the addresses it tries', async () => {
      for (let i = 0; i < 30; i++) await request(`user${i}@example.com`, '203.0.113.66');
      for (let i = 0; i < 10; i++) await request('ada@example.com', '203.0.113.66');
      expect(await request('ada@example.com', '198.51.100.1')).toEqual({ kind: 'sent' });
    });

    it('counts by hashes of the address and the IP, never the values', async () => {
      await request('ada@example.com', '203.0.113.7');
      const keys = [...store.hits.keys()].join(' ');
      expect(keys).toContain(sha256('ada@example.com').toString('hex'));
      expect(keys).toContain(sha256('203.0.113.7').toString('hex'));
      expect(keys).not.toContain('ada@example.com');
      expect(keys).not.toContain('203.0.113.7');
    });
  });

  describe('using a link', () => {
    async function linkFor(email: string): Promise<string> {
      await request(email);
      return tokenIn(mail.sent.at(-1)!.link);
    }

    it('signs in a new address as a new user, with a session cookie token and its cap', async () => {
      const result = await signIn(await linkFor('ada@example.com'), later(MINUTE));
      expect(result).toEqual({
        kind: 'signed_in',
        user: { userId: store.users[0]!.id, email: 'ada@example.com' },
        session: {
          token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
          sessionId: store.sessions[0]!.id,
          absoluteExpiresAt: later(MINUTE + SESSION_MAX_MS),
        },
      });
      expect(store.identities).toEqual([
        { userId: store.users[0]!.id, provider: 'email', subject: 'ada@example.com' },
      ]);
    });

    it('stores the new session with fresh times and only the hash of its token', async () => {
      const result = await signIn(await linkFor('ada@example.com'), later(MINUTE));
      if (result.kind !== 'signed_in') throw new Error(result.kind);
      expect(store.sessions).toEqual([
        {
          id: result.session.sessionId,
          userId: result.user.userId,
          createdAt: later(MINUTE),
          lastSeenAt: later(MINUTE),
          expiresAt: later(MINUTE + SESSION_IDLE_MS),
          absoluteExpiresAt: later(MINUTE + SESSION_MAX_MS),
          revokedAt: null,
        },
      ]);
      expect([...store.tokenHashes.keys()]).toEqual([sha256(result.session.token).toString('hex')]);
    });

    it('signs an address with an account in to that account', async () => {
      const existing = await store.userFor('google', '1001', 'ada@example.com');
      const result = await signIn(await linkFor('ada@example.com'));
      expect(result.kind === 'signed_in' && result.user.userId).toBe(existing.userId);
      expect(store.users).toHaveLength(1);
    });

    it('works once: the second use is refused', async () => {
      const token = await linkFor('ada@example.com');
      expect((await signIn(token)).kind).toBe('signed_in');
      expect(await signIn(token)).toEqual({ kind: 'invalid_link' });
      expect(store.sessions).toHaveLength(1);
    });

    it('marks the link used at the time of use', async () => {
      await signIn(await linkFor('ada@example.com'), later(MINUTE));
      expect(store.emailLinks[0]!.usedAt).toEqual(later(MINUTE));
    });

    it('works until 15 minutes have passed, and not at 15 minutes', async () => {
      const token = await linkFor('ada@example.com');
      expect(await signIn(token, later(15 * MINUTE))).toEqual({ kind: 'invalid_link' });
      expect((await signIn(token, later(15 * MINUTE - 1))).kind).toBe('signed_in');
    });

    it('refuses a link whose secret half was changed, without marking it used', async () => {
      const token = await linkFor('ada@example.com');
      const [selector, verifier] = token.split('.');
      const flipped = `${selector}.${verifier!.slice(0, -1)}${verifier!.endsWith('A') ? 'B' : 'A'}`;
      expect(await signIn(flipped)).toEqual({ kind: 'invalid_link' });
      expect(store.emailLinks[0]!.usedAt).toBeNull();
      expect((await signIn(token)).kind).toBe('signed_in');
    });

    it('refuses an unknown selector and a token of the wrong shape', async () => {
      await linkFor('ada@example.com');
      expect(await signIn(`${'a'.repeat(22)}.${'b'.repeat(43)}`)).toEqual({ kind: 'invalid_link' });
      expect(await signIn('garbage')).toEqual({ kind: 'invalid_link' });
      expect(await signIn(undefined)).toEqual({ kind: 'invalid_link' });
      expect(store.sessions).toEqual([]);
    });

    it('refuses a link that lost a race to another use of it', async () => {
      const token = await linkFor('ada@example.com');
      // Another request used it between this one's read and its write.
      store.useEmailLink = async () => false;
      expect(await signIn(token)).toEqual({ kind: 'invalid_link' });
      expect(store.sessions).toEqual([]);
    });
  });
});
