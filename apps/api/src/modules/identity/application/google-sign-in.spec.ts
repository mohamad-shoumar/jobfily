import { generateKeyPairSync, sign } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { MemoryIdentity, ScriptedProvider } from '../../../testing/identity-memory-ports.js';
import type { Jwk } from '../domain/id-token.js';
import { pkceChallenge } from '../domain/pkce.js';
import { sha256 } from '../domain/secrets.js';
import { SESSION_MAX_MS } from '../domain/session-policy.js';
import { FinishGoogleSignIn, GOOGLE_ATTEMPT_TTL_MS, StartGoogleSignIn } from './google-sign-in.js';

// Google itself is the outside service: its ID tokens are made here with a key made here (a real
// one names a real person and expires within the hour), and the provider answers as scripted.
const NOW = new Date('2026-12-03T10:00:00Z');
const REDIRECT = 'https://app.example.com/api/auth/google/callback';
const MINUTE = 60_000;
const later = (ms: number) => new Date(NOW.getTime() + ms);

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const JWK: Jwk = { ...(publicKey.export({ format: 'jwk' }) as Jwk), kid: 'k1', alg: 'RS256' };
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');

function idToken(claims: Record<string, unknown>): string {
  const input = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({
    iss: 'https://accounts.google.com',
    aud: 'client-123.apps.googleusercontent.com',
    sub: '1001',
    email: 'ada@example.com',
    email_verified: true,
    iat: NOW.getTime() / 1000,
    exp: NOW.getTime() / 1000 + 3600,
    ...claims,
  })}`;
  return `${input}.${sign('sha256', Buffer.from(input), privateKey).toString('base64url')}`;
}

describe('Google sign-in: authorization code flow with PKCE, state and nonce', () => {
  let store: MemoryIdentity;
  let provider: ScriptedProvider;

  beforeEach(() => {
    store = new MemoryIdentity(() => NOW);
    provider = new ScriptedProvider('', [JWK]);
  });

  const start = (now = NOW) =>
    new StartGoogleSignIn(store, provider, fixedClock(now), REDIRECT).execute();
  const finish = (input: { code: unknown; state: unknown; stateCookie: unknown }, now = NOW) =>
    new FinishGoogleSignIn(store, provider, fixedClock(now), REDIRECT).execute(input);

  /** Starts a sign-in and scripts Google's answer with the nonce that start stored. */
  async function started(claims: Record<string, unknown> = {}) {
    const { redirectTo, state } = await start();
    const nonce = new URL(redirectTo).searchParams.get('nonce')!;
    provider.idToken = idToken({ nonce, ...claims });
    return { state, redirectTo };
  }

  describe('start', () => {
    it('sends the browser to the provider with a fresh state, nonce and S256 challenge, for 10 minutes', async () => {
      expect(GOOGLE_ATTEMPT_TTL_MS).toBe(10 * MINUTE);
      const { redirectTo, state, maxAgeSeconds } = await start();
      const url = new URL(redirectTo);
      expect(url.searchParams.get('state')).toBe(state);
      expect(url.searchParams.get('redirect_uri')).toBe(REDIRECT);
      expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(url.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{43}$/);
      expect(maxAgeSeconds).toBe(600);

      const [attempt] = store.googleAttempts;
      expect(attempt).toEqual({
        stateHash: sha256(state),
        nonce: url.searchParams.get('nonce'),
        codeVerifier: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
        createdAt: NOW,
        expiresAt: later(10 * MINUTE),
      });
      expect(url.searchParams.get('code_challenge')).toBe(pkceChallenge(attempt!.codeVerifier));
    });

    it('two starts share nothing', async () => {
      const a = new URL((await start()).redirectTo).searchParams;
      const b = new URL((await start()).redirectTo).searchParams;
      for (const name of ['state', 'nonce', 'code_challenge'])
        expect(a.get(name)).not.toBe(b.get(name));
    });

    it('a new start clears expired attempts, so the table does not grow', async () => {
      await start();
      await start(later(10 * MINUTE));
      expect(store.googleAttempts.map((a) => a.createdAt)).toEqual([later(10 * MINUTE)]);
    });
  });

  describe('finish', () => {
    it('trades the code with the stored PKCE verifier and signs in a new user', async () => {
      const { state } = await started();
      const verifier = store.googleAttempts[0]!.codeVerifier;
      const result = await finish({ code: 'code-1', state, stateCookie: state });
      expect(provider.exchanges).toEqual([
        { code: 'code-1', codeVerifier: verifier, redirectUri: REDIRECT },
      ]);
      expect(provider.keyRequests).toEqual(['k1']);
      expect(result).toEqual({
        kind: 'signed_in',
        user: { userId: store.users[0]!.id, email: 'ada@example.com' },
        session: {
          token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/),
          sessionId: store.sessions[0]!.id,
          absoluteExpiresAt: later(SESSION_MAX_MS),
        },
      });
      expect(store.identities).toEqual([
        { userId: store.users[0]!.id, provider: 'google', subject: '1001' },
      ]);
    });

    it('a verified Google email that already has an account signs in to that account', async () => {
      const existing = await store.userFor('email', 'ada@example.com', 'ada@example.com');
      const { state } = await started({ email: 'Ada@Example.com' });
      const result = await finish({ code: 'c', state, stateCookie: state });
      expect(result.kind === 'signed_in' && result.user.userId).toBe(existing.userId);
    });

    it('the same Google subject keeps its account when its email changes', async () => {
      const first = await started();
      await finish({ code: 'c', state: first.state, stateCookie: first.state });
      const second = await started({ email: 'ada.new@example.com' });
      const result = await finish({ code: 'c', state: second.state, stateCookie: second.state });
      expect(result.kind === 'signed_in' && result.user).toEqual({
        userId: store.users[0]!.id,
        email: 'ada@example.com',
      });
      expect(store.users).toHaveLength(1);
    });

    it('uses an attempt once: the same state again is refused', async () => {
      const { state } = await started();
      expect((await finish({ code: 'c', state, stateCookie: state })).kind).toBe('signed_in');
      expect(await finish({ code: 'c', state, stateCookie: state })).toEqual({
        kind: 'refused',
        reason: 'unknown_state',
      });
    });

    it("refuses a state that is not the browser's own (login CSRF), before asking the provider", async () => {
      const { state } = await started();
      const other = (await start()).state;
      expect(await finish({ code: 'c', state, stateCookie: other })).toEqual({
        kind: 'refused',
        reason: 'state_mismatch',
      });
      expect(await finish({ code: 'c', state, stateCookie: undefined })).toEqual({
        kind: 'refused',
        reason: 'state_mismatch',
      });
      expect(await finish({ code: 'c', state: undefined, stateCookie: state })).toEqual({
        kind: 'refused',
        reason: 'state_mismatch',
      });
      expect(await finish({ code: 'c', state: `${state}x`, stateCookie: state })).toEqual({
        kind: 'refused',
        reason: 'state_mismatch',
      });
      expect(provider.exchanges).toEqual([]);
      expect(store.googleAttempts).toHaveLength(2);
    });

    it('refuses a state it never stored', async () => {
      const state = 'x'.repeat(43);
      expect(await finish({ code: 'c', state, stateCookie: state })).toEqual({
        kind: 'refused',
        reason: 'unknown_state',
      });
    });

    it('refuses an attempt older than 10 minutes, and it is gone after', async () => {
      const { state } = await started();
      expect(await finish({ code: 'c', state, stateCookie: state }, later(10 * MINUTE))).toEqual({
        kind: 'refused',
        reason: 'expired_state',
      });
      expect(store.googleAttempts).toEqual([]);
      expect(provider.exchanges).toEqual([]);
    });

    it('accepts an attempt just under 10 minutes old', async () => {
      const { state } = await started();
      const result = await finish({ code: 'c', state, stateCookie: state }, later(10 * MINUTE - 1));
      expect(result.kind).toBe('signed_in');
    });

    it('refuses a missing or oversized code without asking the provider', async () => {
      const a = await started();
      expect(await finish({ code: undefined, state: a.state, stateCookie: a.state })).toEqual({
        kind: 'refused',
        reason: 'no_code',
      });
      const b = await started();
      expect(
        await finish({ code: 'c'.repeat(2049), state: b.state, stateCookie: b.state }),
      ).toEqual({
        kind: 'refused',
        reason: 'no_code',
      });
      expect(provider.exchanges).toEqual([]);
    });

    it('a failed exchange is a refusal, not a crash', async () => {
      const { state } = await started();
      provider.idToken = new Error('invalid_grant');
      expect(await finish({ code: 'c', state, stateCookie: state })).toEqual({
        kind: 'refused',
        reason: 'exchange_failed',
      });
    });

    it('signing keys that cannot be fetched are a refusal', async () => {
      const { state } = await started();
      provider.keys = new Error('jwks down');
      expect(await finish({ code: 'c', state, stateCookie: state })).toEqual({
        kind: 'refused',
        reason: 'keys_unavailable',
      });
    });

    it.each([
      ['the nonce of another sign-in', { nonce: 'other' }, 'nonce'],
      ['an unverified email', { email_verified: false }, 'email_not_verified'],
      ['another audience', { aud: 'someone-else' }, 'audience'],
      ['an expired token', { exp: NOW.getTime() / 1000 - 3600 }, 'expired'],
    ])('refuses an ID token with %s, and signs no one in', async (_case, claims, reason) => {
      const { state } = await started(claims);
      expect(await finish({ code: 'c', state, stateCookie: state })).toEqual({
        kind: 'refused',
        reason,
      });
      expect(store.users).toEqual([]);
      expect(store.sessions).toEqual([]);
    });
  });
});
