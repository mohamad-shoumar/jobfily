import { describe, expect, it } from 'vitest';
import { type ConsentResponse, EXTENSION_REDIRECT_URI } from '@jobfily/shared';
import { clientLine, consentError, framed, isExtension } from './consent-text';

const claude: ConsentResponse = {
  client: {
    id: 'https://claude.ai/oauth/mcp-oauth-client-metadata',
    kind: 'metadata_document',
    name: 'Claude',
    uri: 'https://claude.ai',
    domain: 'claude.ai',
  },
  redirectUri: 'https://claude.ai/api/mcp/auth_callback',
  redirectHost: 'claude.ai',
  loopbackOnly: false,
  scopes: [],
};

describe('the consent page text', () => {
  it('a client with a metadata document is named with the domain its details were read from', () => {
    expect(clientLine(claude)).toBe('Claude (details checked at claude.ai)');
  });

  it("a registered client's name is its own claim, and the page says so", () => {
    expect(
      clientLine({
        ...claude,
        client: { id: 'jfm_x', kind: 'registered', name: 'Some Tool', uri: null, domain: null },
      }),
    ).toBe('"Some Tool" (a name the app gave itself; Jobfily has not checked it)');
    expect(
      clientLine({
        ...claude,
        client: { id: 'jfm_x', kind: 'registered', name: null, uri: null, domain: null },
      }),
    ).toBe('An app that gave no name');
  });

  it('the Jobfily extension is known by where its answer goes, never by the name a client gives', () => {
    expect(isExtension({ ...claude, redirectUri: EXTENSION_REDIRECT_URI })).toBe(true);
    expect(isExtension({ ...claude, redirectUri: `${EXTENSION_REDIRECT_URI}/x` })).toBe(false);
    expect(
      isExtension({ ...claude, client: { ...claude.client, name: 'Jobfily extension' } }),
    ).toBe(false);
  });

  it('a request the server would not send on says why, from a fixed list only', () => {
    expect(consentError('client')).toMatch(/app asking is unknown/);
    expect(consentError('redirect_uri')).toMatch(/address it did not register/);
    for (const other of ['<script>alert(1)</script>', 'constructor', '__proto__'])
      expect(consentError(other)).toBe(consentError('anything else'));
  });

  it('the page knows when another site shows it in a frame, so it never offers Allow there (clickjacking)', () => {
    const top = {} as Window;
    expect(framed({ top, self: top } as unknown as Window)).toBe(false);
    expect(framed({ top, self: {} } as unknown as Window)).toBe(true);
    expect(framed({ top: null, self: top } as unknown as Window)).toBe(true);
  });
});
