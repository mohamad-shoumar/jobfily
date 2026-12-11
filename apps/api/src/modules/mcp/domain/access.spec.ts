import { EXTENSION_REDIRECT_URI } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { judgeAccess } from './access.js';
import { mcpEndpoints } from './resource.js';
import { ASSISTANT_SCOPES } from './scopes.js';

const ENDPOINTS = mcpEndpoints('https://jobs.example.com');
const MCP = 'https://jobs.example.com/api/mcp';
const AUTOFILL = 'https://jobs.example.com/api/autofill';
const CLAUDE = 'https://claude.ai/api/mcp/auth_callback';

const judge = (
  redirectUri: string,
  asked: { scope?: string | undefined; resource?: string | undefined },
) => judgeAccess({ scope: undefined, resource: undefined, ...asked, redirectUri }, ENDPOINTS);

describe('what a token may be for: an assistant the MCP server, the extension Autofill, never both', () => {
  it('the extension asking for autofill on the autofill resource gets that and nothing else', () => {
    expect(judge(EXTENSION_REDIRECT_URI, { scope: 'autofill', resource: AUTOFILL })).toEqual({
      ok: true,
      scopes: ['autofill'],
      resource: AUTOFILL,
    });
  });

  it.each([
    ['no scope at all', undefined],
    ['an empty scope', ' '],
    ["an assistant's scope", 'shortlist:read'],
    ["autofill and an assistant's scope", 'autofill shortlist:read'],
  ])(
    'on the autofill resource, %s is invalid_scope: autofill must be asked for',
    (_what, scope) => {
      expect(judge(EXTENSION_REDIRECT_URI, { scope, resource: AUTOFILL })).toMatchObject({
        ok: false,
        error: 'invalid_scope',
      });
    },
  );

  it.each([
    ['an assistant', CLAUDE],
    ['a client on this computer', 'http://127.0.0.1:43123/callback'],
    ['an address that only starts like the extension’s', `${EXTENSION_REDIRECT_URI}/x`],
  ])('%s asking for the autofill resource is invalid_target, whatever it asks', (_what, uri) => {
    for (const scope of ['autofill', undefined, 'shortlist:read'])
      expect(judge(uri, { scope, resource: AUTOFILL })).toMatchObject({
        ok: false,
        error: 'invalid_target',
      });
  });

  it.each([
    ['the MCP resource', MCP],
    ['no resource', undefined],
  ])('autofill asked with %s is an unknown scope, for the extension too', (_what, resource) => {
    for (const uri of [CLAUDE, EXTENSION_REDIRECT_URI])
      expect(judge(uri, { scope: 'autofill', resource })).toEqual({
        ok: false,
        error: 'invalid_scope',
        description: 'unknown scope: autofill',
      });
  });

  it('with the MCP resource or none, a request that names no scope gets every scope but autofill', () => {
    for (const uri of [CLAUDE, EXTENSION_REDIRECT_URI])
      for (const resource of [MCP, undefined])
        expect(judge(uri, { resource })).toEqual({
          ok: true,
          scopes: [...ASSISTANT_SCOPES],
          resource: MCP,
        });
  });

  it('any other resource is invalid_target (RFC 8707)', () => {
    for (const resource of ['https://other.example/api/autofill', `${AUTOFILL}/x`, 'autofill'])
      expect(judge(EXTENSION_REDIRECT_URI, { scope: 'autofill', resource })).toMatchObject({
        ok: false,
        error: 'invalid_target',
      });
  });
});
