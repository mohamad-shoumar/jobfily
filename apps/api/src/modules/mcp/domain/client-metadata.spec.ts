import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  checkMetadataDocument,
  checkRegistration,
  isMetadataDocumentUrl,
} from './client-metadata.js';

// Real client ID metadata documents, fetched on 2026-12-03 from the URL each names as its client_id:
// Claude (claude.ai, Claude Desktop), Claude Code and ChatGPT.
const fixture = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '__fixtures__', `cimd-${name}-2026-12-03.json`),
      'utf8',
    ),
  );
const CLAUDE = 'https://claude.ai/oauth/mcp-oauth-client-metadata';
const CLAUDE_CODE = 'https://claude.ai/oauth/claude-code-client-metadata';
const CHATGPT = 'https://chatgpt.com/oauth/client.json';

describe('client ID metadata documents', () => {
  it('a client_id is a metadata document URL when it is https with a path', () => {
    expect(isMetadataDocumentUrl(CLAUDE)).toBe(true);
    expect(isMetadataDocumentUrl(CHATGPT)).toBe(true);
    for (const id of [
      'https://claude.ai',
      'https://claude.ai/',
      'http://claude.ai/oauth/client.json',
      'https://claude.ai/oauth/client.json#x',
      'https://claude.ai/oauth/client.json?x=1',
      'https://u:p@claude.ai/oauth/client.json',
      'mcp_0123456789abcdef',
      '',
      // Forms the clients table refuses: they must be no client, never a failed save.
      'HTTPS://claude.ai/oauth/client.json',
      'https://claude.ai/oauth/client.json\u0000',
      `https://claude.ai/${'a'.repeat(500)}`,
    ]) {
      expect(isMetadataDocumentUrl(id), id).toBe(false);
    }
  });

  it("accepts Claude's document: a public client with Claude's one callback", () => {
    expect(checkMetadataDocument(CLAUDE, fixture('claude'))).toEqual({
      ok: true,
      client: {
        name: 'Claude',
        uri: 'https://claude.ai',
        redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
      },
    });
  });

  it("accepts Claude Code's document, whose callbacks are loopback addresses", () => {
    const checked = checkMetadataDocument(CLAUDE_CODE, fixture('claude-code'));
    expect(checked).toEqual({
      ok: true,
      client: {
        name: 'Claude Code',
        uri: 'https://claude.ai',
        redirectUris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
      },
    });
  });

  it("accepts ChatGPT's document: it prefers private_key_jwt but lists none, which is what this server offers", () => {
    expect(checkMetadataDocument(CHATGPT, fixture('chatgpt'))).toEqual({
      ok: true,
      client: {
        name: 'ChatGPT',
        uri: 'https://chatgpt.com/',
        redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
      },
    });
  });

  it('refuses a document whose client_id is not exactly the URL it was fetched from', () => {
    const doc = fixture('claude');
    expect(
      checkMetadataDocument('https://evil.example/oauth/mcp-oauth-client-metadata', doc),
    ).toEqual({
      ok: false,
      error: 'invalid_client_metadata',
      description: 'client_id does not match the document URL',
    });
    expect(checkMetadataDocument(`${CLAUDE}/`, doc).ok).toBe(false);
  });

  it('refuses a document with no name, no redirect URIs, or a redirect URI that is neither https nor loopback', () => {
    const base = fixture('claude') as Record<string, unknown>;
    expect(checkMetadataDocument(CLAUDE, { ...base, client_name: undefined }).ok).toBe(false);
    expect(checkMetadataDocument(CLAUDE, { ...base, client_name: '  ' }).ok).toBe(false);
    expect(checkMetadataDocument(CLAUDE, { ...base, redirect_uris: [] }).ok).toBe(false);
    expect(
      checkMetadataDocument(CLAUDE, { ...base, redirect_uris: 'https://claude.ai/cb' }).ok,
    ).toBe(false);
    expect(
      checkMetadataDocument(CLAUDE, { ...base, redirect_uris: ['http://claude.ai/cb'] }),
    ).toEqual({
      ok: false,
      error: 'invalid_redirect_uri',
      description: 'redirect_uris must be https, or http on a loopback address',
    });
  });

  it('refuses a document that can only authenticate with a secret or a signed assertion, or carries a secret', () => {
    const base = fixture('chatgpt') as Record<string, unknown>;
    expect(
      checkMetadataDocument(CHATGPT, {
        ...base,
        token_endpoint_auth_methods_supported: ['private_key_jwt'],
      }),
    ).toEqual({
      ok: false,
      error: 'invalid_client_metadata',
      description: 'this server accepts public clients only (token_endpoint_auth_method none)',
    });
    const claude = fixture('claude') as Record<string, unknown>;
    expect(
      checkMetadataDocument(CLAUDE, {
        ...claude,
        token_endpoint_auth_method: 'client_secret_basic',
      }).ok,
    ).toBe(false);
    expect(checkMetadataDocument(CLAUDE, { ...claude, client_secret: 'x' }).ok).toBe(false);
  });

  it('refuses a document that is not a JSON object, or whose client_uri is not https', () => {
    expect(checkMetadataDocument(CLAUDE, null).ok).toBe(false);
    expect(checkMetadataDocument(CLAUDE, ['x']).ok).toBe(false);
    expect(checkMetadataDocument(CLAUDE, 'text').ok).toBe(false);
    const claude = fixture('claude') as Record<string, unknown>;
    expect(checkMetadataDocument(CLAUDE, { ...claude, client_uri: 'javascript:alert(1)' }).ok).toBe(
      false,
    );
  });

  it('a name cannot hide or turn around the words the consent page puts after it', () => {
    const claude = fixture('claude') as Record<string, unknown>;
    // Right-to-left override, isolate, zero-width space and Unicode tag characters.
    for (const hidden of ['\u202e', '\u2067', '\u200b', '\u{e0041}']) {
      const checked = checkMetadataDocument(CLAUDE, {
        ...claude,
        client_name: `Cl${hidden}aude${hidden}`,
      });
      expect(checked.ok && checked.client.name).toBe('Claude');
    }
  });

  it('a name with control characters is cleaned, and one longer than 100 characters refused', () => {
    const claude = fixture('claude') as Record<string, unknown>;
    const checked = checkMetadataDocument(CLAUDE, { ...claude, client_name: ' Claude\u0000\n ' });
    expect(checked.ok && checked.client.name).toBe('Claude');
    expect(checkMetadataDocument(CLAUDE, { ...claude, client_name: 'x'.repeat(101) }).ok).toBe(
      false,
    );
  });
});

describe('dynamic client registration (RFC 7591)', () => {
  // What the SDK's own client sends, and what Claude sends when it falls back to registration.
  const claudeDcr = {
    client_name: 'Claude',
    redirect_uris: ['https://claude.ai/api/mcp/auth_callback'],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  };

  it('registers a public client with its name, link and redirect URIs', () => {
    expect(checkRegistration({ ...claudeDcr, client_uri: 'https://claude.ai' })).toEqual({
      ok: true,
      client: {
        name: 'Claude',
        uri: 'https://claude.ai',
        redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
      },
    });
  });

  it('a client that gives no name is registered without one; the consent page says so', () => {
    const checked = checkRegistration({ redirect_uris: ['http://127.0.0.1:9000/cb'] });
    expect(checked).toEqual({
      ok: true,
      client: { name: null, uri: null, redirectUris: ['http://127.0.0.1:9000/cb'] },
    });
  });

  it('asks for a client secret method are answered as a public client: this server issues no secrets', () => {
    expect(
      checkRegistration({ ...claudeDcr, token_endpoint_auth_method: 'client_secret_post' }).ok,
    ).toBe(true);
  });

  it('refuses no redirect URI, more than 10, or one that is neither https nor loopback', () => {
    expect(checkRegistration({ client_name: 'x' })).toEqual({
      ok: false,
      error: 'invalid_redirect_uri',
      description: 'redirect_uris must list 1 to 10 URIs',
    });
    expect(
      checkRegistration({
        redirect_uris: Array.from({ length: 11 }, (_, i) => `https://a.example/${i}`),
      }).ok,
    ).toBe(false);
    expect(checkRegistration({ redirect_uris: ['http://evil.example/cb'] })).toEqual({
      ok: false,
      error: 'invalid_redirect_uri',
      description: 'redirect_uris must be https, or http on a loopback address',
    });
    expect(checkRegistration({ redirect_uris: [42] }).ok).toBe(false);
  });

  it('refuses grant or response types without the authorization code flow', () => {
    expect(checkRegistration({ ...claudeDcr, grant_types: ['client_credentials'] })).toEqual({
      ok: false,
      error: 'invalid_client_metadata',
      description: 'grant_types must include authorization_code',
    });
    expect(checkRegistration({ ...claudeDcr, response_types: ['token'] })).toEqual({
      ok: false,
      error: 'invalid_client_metadata',
      description: 'response_types must include code',
    });
  });

  it('refuses a body that is not an object, a name over 100 characters, or a client_uri that is not https', () => {
    expect(checkRegistration(null).ok).toBe(false);
    expect(checkRegistration([claudeDcr]).ok).toBe(false);
    expect(checkRegistration({ ...claudeDcr, client_name: 'x'.repeat(101) }).ok).toBe(false);
    expect(checkRegistration({ ...claudeDcr, client_name: 42 }).ok).toBe(false);
    for (const uri of ['http://claude.ai', 'HTTPS://claude.ai', 'https://claude.ai/\u0000'])
      expect(checkRegistration({ ...claudeDcr, client_uri: uri }).ok, uri).toBe(false);
  });
});
