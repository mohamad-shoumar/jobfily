import { describe, expect, it } from 'vitest';
import {
  acceptableRedirectUri,
  loopbackOnly,
  redirectHost,
  redirectUriMatches,
} from './redirect-uri.js';

describe('redirect URIs', () => {
  it('an https URI, or http on a loopback address, may be registered', () => {
    for (const uri of [
      'https://claude.ai/api/mcp/auth_callback',
      'https://chatgpt.com/connector_platform_oauth_redirect',
      'https://chatgpt.com/connector/oauth/abc123?x=1',
      'http://localhost/callback',
      'http://127.0.0.1:3118/callback',
      'http://[::1]:8080/cb',
    ]) {
      expect(acceptableRedirectUri(uri), uri).toBe(true);
    }
  });

  it('plain http elsewhere, other schemes, a fragment, user info or no URL at all is refused', () => {
    for (const uri of [
      'http://claude.ai/api/mcp/auth_callback',
      'http://localhost.evil.example/cb',
      'javascript:alert(1)',
      'cursor://anysphere.cursor/oauth',
      'https://claude.ai/cb#fragment',
      'https://user:pass@claude.ai/cb',
      '/relative/path',
      'not a url',
      '',
      'https://claude.ai/cb\u0000',
      ' https://claude.ai/cb',
      `https://claude.ai/${'a'.repeat(2000)}`,
    ]) {
      expect(acceptableRedirectUri(uri), uri).toBe(false);
    }
  });

  it('the redirect URI in a request must equal a registered one exactly', () => {
    const registered = ['https://claude.ai/api/mcp/auth_callback'];
    expect(redirectUriMatches(registered, 'https://claude.ai/api/mcp/auth_callback')).toBe(true);
    for (const given of [
      'https://claude.ai/api/mcp/auth_callback/',
      'https://claude.ai/api/mcp/auth_callback?x=1',
      'https://CLAUDE.ai/api/mcp/auth_callback',
      'https://claude.ai/api/mcp/auth_callback#',
      'https://claude.ai:443/api/mcp/auth_callback',
      'https://claude.ai/api/mcp',
      'https://evil.example/api/mcp/auth_callback',
    ]) {
      expect(redirectUriMatches(registered, given), given).toBe(false);
    }
  });

  it('a registered loopback URI matches on any port, everything else exact (RFC 8252 section 7.3)', () => {
    const registered = ['http://localhost/callback', 'http://127.0.0.1/callback'];
    expect(redirectUriMatches(registered, 'http://localhost:3118/callback')).toBe(true);
    expect(redirectUriMatches(registered, 'http://127.0.0.1:50123/callback')).toBe(true);
    expect(redirectUriMatches(registered, 'http://localhost/callback')).toBe(true);
    for (const given of [
      'http://localhost:3118/other',
      'http://localhost:3118/callback?x=1',
      'https://localhost:3118/callback',
      'http://[::1]:3118/callback',
      'http://localhost.evil.example:3118/callback',
      'http://evil.example/callback',
      'http://localhost:3118/callback#fragment',
      'http://evil.example@localhost:3118/callback',
    ]) {
      expect(redirectUriMatches(registered, given), given).toBe(false);
    }
  });

  it('a registered https URI never matches on another port', () => {
    expect(redirectUriMatches(['https://app.example/cb'], 'https://app.example:8443/cb')).toBe(
      false,
    );
  });

  it('the consent page names the host the code will be sent to, and warns when that can only be this computer', () => {
    expect(redirectHost('https://claude.ai/api/mcp/auth_callback')).toBe('claude.ai');
    expect(redirectHost('http://127.0.0.1:3118/callback')).toBe('127.0.0.1');
    expect(loopbackOnly(['http://localhost/callback', 'http://127.0.0.1/callback'])).toBe(true);
    expect(loopbackOnly(['https://claude.ai/api/mcp/auth_callback'])).toBe(false);
    expect(loopbackOnly(['https://claude.ai/cb', 'http://localhost/cb'])).toBe(false);
  });
});
