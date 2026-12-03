import { describe, expect, it } from 'vitest';
import { MCP_SCOPES, SCOPE_DESCRIPTIONS, grants, parseScope, scopeText } from './scopes.js';

describe('MCP scopes', () => {
  it('there are two: reading the shortlist, and changing filters and hidden jobs', () => {
    expect([...MCP_SCOPES]).toEqual(['shortlist:read', 'shortlist:write']);
    for (const scope of MCP_SCOPES) expect(SCOPE_DESCRIPTIONS[scope].length).toBeGreaterThan(10);
  });

  it('no scope asked for means every scope (the consent page lists each one)', () => {
    expect(parseScope(undefined)).toEqual({
      ok: true,
      scopes: ['shortlist:read', 'shortlist:write'],
    });
    expect(parseScope('')).toEqual({ ok: true, scopes: ['shortlist:read', 'shortlist:write'] });
    expect(parseScope('   ')).toEqual({ ok: true, scopes: ['shortlist:read', 'shortlist:write'] });
  });

  it('a scope list is space-separated, each scope once, in a fixed order', () => {
    expect(parseScope('shortlist:write shortlist:read')).toEqual({
      ok: true,
      scopes: ['shortlist:read', 'shortlist:write'],
    });
    expect(parseScope('shortlist:read  shortlist:read')).toEqual({
      ok: true,
      scopes: ['shortlist:read'],
    });
  });

  it('a scope this server does not know is refused, naming it', () => {
    expect(parseScope('shortlist:read admin')).toEqual({ ok: false, unknown: ['admin'] });
    expect(parseScope('openid email')).toEqual({ ok: false, unknown: ['openid', 'email'] });
  });

  it('a request is allowed only when every scope it needs was granted', () => {
    expect(grants(['shortlist:read'], 'shortlist:read')).toBe(true);
    expect(grants(['shortlist:read'], 'shortlist:write')).toBe(false);
    expect(grants(['shortlist:read', 'shortlist:write'], 'shortlist:write')).toBe(true);
    expect(grants([], 'shortlist:read')).toBe(false);
  });

  it('scopes are written back space-separated', () => {
    expect(scopeText(['shortlist:read', 'shortlist:write'])).toBe('shortlist:read shortlist:write');
  });
});
