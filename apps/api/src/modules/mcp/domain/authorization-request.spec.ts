import { describe, expect, it } from 'vitest';
import {
  checkAuthorizationRequest,
  checkRedirectUri,
  redirectWith,
} from './authorization-request.js';

const RESOURCE = 'https://jobs.example.com/api/mcp';
const CHALLENGE = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
const CLAUDE_CALLBACK = 'https://claude.ai/api/mcp/auth_callback';

/** An authorization request as Claude sends it. */
const request = (over: Record<string, unknown> = {}) => ({
  response_type: 'code',
  client_id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
  redirect_uri: CLAUDE_CALLBACK,
  code_challenge: CHALLENGE,
  code_challenge_method: 'S256',
  scope: 'shortlist:read shortlist:write',
  state: 'af0ifjsldkj',
  resource: RESOURCE,
  ...over,
});

describe('an authorization request', () => {
  describe('before anything can be sent back: the redirect URI', () => {
    it('is the registered one', () => {
      expect(checkRedirectUri(request(), [CLAUDE_CALLBACK])).toEqual({
        ok: true,
        redirectUri: CLAUDE_CALLBACK,
      });
    });

    it('missing, repeated or not registered, nothing is sent to it', () => {
      expect(checkRedirectUri(request({ redirect_uri: undefined }), [CLAUDE_CALLBACK])).toEqual({
        ok: false,
        description: 'redirect_uri is missing',
      });
      expect(
        checkRedirectUri(request({ redirect_uri: [CLAUDE_CALLBACK, CLAUDE_CALLBACK] }), [
          CLAUDE_CALLBACK,
        ]).ok,
      ).toBe(false);
      expect(
        checkRedirectUri(request({ redirect_uri: 'https://evil.example/cb' }), [CLAUDE_CALLBACK]),
      ).toEqual({
        ok: false,
        description: 'redirect_uri is not one this client registered',
      });
    });
  });

  describe('the rest, whose errors go back to the client', () => {
    it("Claude's request is accepted as it is", () => {
      expect(checkAuthorizationRequest(request(), RESOURCE)).toEqual({
        ok: true,
        request: {
          codeChallenge: CHALLENGE,
          scopes: ['shortlist:read', 'shortlist:write'],
          resource: RESOURCE,
          state: 'af0ifjsldkj',
        },
      });
    });

    it('no state and no scope: none is sent back, and every scope is asked for', () => {
      const checked = checkAuthorizationRequest(
        request({ state: undefined, scope: undefined }),
        RESOURCE,
      );
      expect(checked).toEqual({
        ok: true,
        request: {
          codeChallenge: CHALLENGE,
          scopes: ['shortlist:read', 'shortlist:write'],
          resource: RESOURCE,
          state: null,
        },
      });
    });

    it('no resource binds the token to this server anyway; an upper-case host is the same resource', () => {
      const none = checkAuthorizationRequest(request({ resource: undefined }), RESOURCE);
      expect(none.ok && none.request.resource).toBe(RESOURCE);
      const upper = checkAuthorizationRequest(
        request({ resource: 'HTTPS://JOBS.EXAMPLE.COM/api/mcp' }),
        RESOURCE,
      );
      expect(upper.ok && upper.request.resource).toBe(RESOURCE);
    });

    it('a token for another resource is refused: invalid_target (RFC 8707)', () => {
      expect(
        checkAuthorizationRequest(request({ resource: 'https://other.example/mcp' }), RESOURCE),
      ).toEqual({
        ok: false,
        error: 'invalid_target',
        description: 'resource must be this server: https://jobs.example.com/api/mcp',
        state: 'af0ifjsldkj',
      });
    });

    it('only the authorization code flow: response_type code', () => {
      expect(checkAuthorizationRequest(request({ response_type: 'token' }), RESOURCE)).toEqual({
        ok: false,
        error: 'unsupported_response_type',
        description: 'response_type must be code',
        state: 'af0ifjsldkj',
      });
    });

    it('PKCE is required, S256 only', () => {
      for (const over of [
        { code_challenge: undefined },
        { code_challenge_method: undefined },
        { code_challenge_method: 'plain' },
        { code_challenge: 'short' },
        { code_challenge: `${CHALLENGE}!` },
      ]) {
        const checked = checkAuthorizationRequest(request(over), RESOURCE);
        expect(checked.ok, JSON.stringify(over)).toBe(false);
        expect(!checked.ok && checked.error).toBe('invalid_request');
      }
    });

    it('a scope this server does not have is invalid_scope', () => {
      expect(
        checkAuthorizationRequest(request({ scope: 'openid shortlist:read' }), RESOURCE),
      ).toEqual({
        ok: false,
        error: 'invalid_scope',
        description: 'unknown scope: openid',
        state: 'af0ifjsldkj',
      });
    });

    it('a state with a NUL, which the database cannot store, is invalid_request and not sent back', () => {
      const nul = checkAuthorizationRequest(request({ state: 'a\u0000b' }), RESOURCE);
      expect(nul).toMatchObject({ ok: false, error: 'invalid_request', state: null });
    });

    it('a parameter sent twice, or a state over 1000 characters, is invalid_request', () => {
      const twice = checkAuthorizationRequest(
        request({ scope: ['shortlist:read', 'shortlist:read'] }),
        RESOURCE,
      );
      expect(!twice.ok && twice.error).toBe('invalid_request');
      const long = checkAuthorizationRequest(request({ state: 'x'.repeat(1001) }), RESOURCE);
      expect(!long.ok && long.error).toBe('invalid_request');
      expect(!long.ok && long.state).toBeNull();
    });
  });

  describe('the answer sent to the redirect URI', () => {
    it("adds the parameters to the URI's own query, leaving out the empty ones", () => {
      expect(
        redirectWith('https://chatgpt.com/connector/oauth/abc?x=1', {
          code: 'jfc_abc',
          state: 'st',
          iss: 'https://jobs.example.com',
          error: null,
        }),
      ).toBe(
        'https://chatgpt.com/connector/oauth/abc?x=1&code=jfc_abc&state=st&iss=https%3A%2F%2Fjobs.example.com',
      );
    });
  });
});
