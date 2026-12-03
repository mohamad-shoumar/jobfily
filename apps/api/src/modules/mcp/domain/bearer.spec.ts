import { describe, expect, it } from 'vitest';
import { bearerChallenge, bearerToken } from './bearer.js';

describe('the bearer token in a request (RFC 6750)', () => {
  it('is read from "Bearer <token>", the scheme in any case', () => {
    expect(bearerToken('Bearer jfa_abc')).toBe('jfa_abc');
    expect(bearerToken('bearer jfa_abc')).toBe('jfa_abc');
    expect(bearerToken('BEARER   jfa_abc')).toBe('jfa_abc');
  });

  it('anything else is no token: another scheme, an empty one, two values, or no header', () => {
    for (const header of [
      'Basic abc',
      'Bearer',
      'Bearer ',
      'Bearer a b',
      'jfa_abc',
      '',
      undefined,
      ['Bearer a'],
    ]) {
      expect(bearerToken(header), JSON.stringify(header)).toBeNull();
    }
  });
});

describe('the WWW-Authenticate challenge', () => {
  const metadata = 'https://jobs.example.com/.well-known/oauth-protected-resource/api/mcp';

  it('a 401 points to the protected resource metadata and names the scopes to ask for', () => {
    expect(
      bearerChallenge({ resourceMetadata: metadata, scope: 'shortlist:read shortlist:write' }),
    ).toBe(`Bearer resource_metadata="${metadata}", scope="shortlist:read shortlist:write"`);
  });

  it('a refused token says why: invalid_token, with a description', () => {
    expect(
      bearerChallenge({
        resourceMetadata: metadata,
        scope: 'shortlist:read',
        error: 'invalid_token',
        description: 'The access token expired',
      }),
    ).toBe(
      `Bearer error="invalid_token", error_description="The access token expired", resource_metadata="${metadata}", scope="shortlist:read"`,
    );
  });

  it('quotes and backslashes in a value are escaped, so a value cannot add a parameter', () => {
    expect(
      bearerChallenge({
        resourceMetadata: metadata,
        scope: 'a',
        error: 'invalid_token',
        description: 'x", scope="all\\',
      }),
    ).toContain('error_description="x\\", scope=\\"all\\\\"');
  });
});
