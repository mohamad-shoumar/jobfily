import { McpScope } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import {
  ASSISTANT_SCOPES,
  MCP_SCOPES,
  SCOPE_DESCRIPTIONS,
  TOOL_SCOPES,
  grants,
  parseScope,
  scopeForTool,
  scopeText,
} from './scopes.js';

describe('MCP scopes', () => {
  it('assistants have six, the extension one of its own, and each says in plain words what it allows', () => {
    expect([...ASSISTANT_SCOPES]).toEqual([
      'shortlist:read',
      'shortlist:write',
      'applications:read',
      'applications:write',
      'profile:read',
      'profile:write',
    ]);
    expect([...MCP_SCOPES]).toEqual([...ASSISTANT_SCOPES, 'autofill']);
    expect(McpScope.options).toEqual([...MCP_SCOPES]);
    for (const scope of MCP_SCOPES) expect(SCOPE_DESCRIPTIONS[scope].length).toBeGreaterThan(10);
    expect(SCOPE_DESCRIPTIONS.autofill).toMatch(/^Fill application forms/);
  });

  it('the consent page names all that the tools of a scope give out', () => {
    expect(SCOPE_DESCRIPTIONS['applications:read']).toMatch(/stages.*questions.*answers/);
    expect(SCOPE_DESCRIPTIONS['applications:write']).toMatch(/applied.*answers/);
    expect(SCOPE_DESCRIPTIONS['profile:read']).toMatch(/CV.*name and contact details/);
  });

  it('no scope asked for means every scope an assistant may have, never autofill', () => {
    for (const none of [undefined, '', '   '])
      expect(parseScope(none)).toEqual({ ok: true, scopes: [...ASSISTANT_SCOPES] });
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
    expect(parseScope('shortlist:read autofill')).toEqual({ ok: false, unknown: ['autofill'] });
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

  it('each tool needs exactly one scope: reading tools a :read one, changing tools the :write one', () => {
    expect(TOOL_SCOPES).toEqual({
      search_jobs: 'shortlist:read',
      get_job: 'shortlist:read',
      get_filters: 'shortlist:read',
      set_filters: 'shortlist:write',
      hide_job: 'shortlist:write',
      unhide_job: 'shortlist:write',
      list_applications: 'applications:read',
      move_application: 'applications:write',
      get_form_questions: 'applications:read',
      save_job_answers: 'applications:write',
      get_cv_text: 'profile:read',
      get_work_history: 'profile:read',
      save_work_history: 'profile:write',
    });
    expect(scopeForTool('hide_job')).toBe('shortlist:write');
    expect(scopeForTool('no_such_tool')).toBeNull();
    expect(scopeForTool('toString')).toBeNull();
    expect(scopeForTool(42)).toBeNull();
  });
});
