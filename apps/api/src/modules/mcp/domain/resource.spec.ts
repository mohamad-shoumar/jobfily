import { describe, expect, it } from 'vitest';
import { mcpEndpoints, sameResource } from './resource.js';

describe('the MCP server and authorization server URLs (RFC 8707, RFC 9728, RFC 8414)', () => {
  const app = 'https://jobs.example.com';

  it('every URL comes from the app origin: the api is reached under /api, metadata at the root', () => {
    expect(mcpEndpoints(app)).toEqual({
      issuer: 'https://jobs.example.com',
      resource: 'https://jobs.example.com/api/mcp',
      autofillResource: 'https://jobs.example.com/api/autofill',
      resourceMetadata: 'https://jobs.example.com/.well-known/oauth-protected-resource/api/mcp',
      authorizationServerMetadata:
        'https://jobs.example.com/.well-known/oauth-authorization-server',
      authorization: 'https://jobs.example.com/api/oauth/authorize',
      token: 'https://jobs.example.com/api/oauth/token',
      registration: 'https://jobs.example.com/api/oauth/register',
      revocation: 'https://jobs.example.com/api/oauth/revoke',
      consentPage: 'https://jobs.example.com/oauth/consent',
    });
  });

  it('a local origin keeps its port', () => {
    expect(mcpEndpoints('http://127.0.0.1:5173').resource).toBe('http://127.0.0.1:5173/api/mcp');
  });

  it('the resource matches itself, with upper-case scheme or host, or a trailing slash', () => {
    const resource = 'https://jobs.example.com/api/mcp';
    expect(sameResource(resource, resource)).toBe(true);
    expect(sameResource('HTTPS://JOBS.EXAMPLE.COM/api/mcp', resource)).toBe(true);
    expect(sameResource('https://jobs.example.com/api/mcp/', resource)).toBe(true);
    expect(sameResource('https://jobs.example.com:443/api/mcp', resource)).toBe(true);
  });

  it('another server, path, port, scheme, a query or a fragment is another resource', () => {
    const resource = 'https://jobs.example.com/api/mcp';
    for (const other of [
      'https://evil.example.com/api/mcp',
      'https://jobs.example.com',
      'https://jobs.example.com/',
      'https://jobs.example.com/api/MCP',
      'https://jobs.example.com/api/mcp/x',
      'https://jobs.example.com:8443/api/mcp',
      'http://jobs.example.com/api/mcp',
      'https://jobs.example.com/api/mcp?x=1',
      'https://jobs.example.com/api/mcp#f',
      'https://user@jobs.example.com/api/mcp',
      'jobs.example.com/api/mcp',
      '',
    ]) {
      expect(sameResource(other, resource), other).toBe(false);
    }
  });
});
