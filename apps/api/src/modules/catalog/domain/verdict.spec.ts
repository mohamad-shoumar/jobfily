import { describe, expect, it } from 'vitest';
import { NOT_DEVELOPER, NOT_STATED } from './taxonomy.js';
import { verdictFor } from './verdict.js';

// Evidence strings are titles quoted from the recorded fixtures: GitLab "AI Engineer" (Greenhouse)
// and macrae "Associate Knowledge Manager" (Greenhouse, live 2026-12-01).

describe('verdictFor: the posting verdict follows the role tag', () => {
  it('a developer role is a developer posting, and the reason quotes the role and its words', () => {
    const v = verdictFor({ value: 'ai_engineer', evidence: 'AI Engineer' });
    expect(v.verdict).toBe('developer');
    expect(v.reason).toContain('ai_engineer');
    expect(v.reason).toContain('"AI Engineer"');
  });

  it('not_developer is a not_developer posting, and the reason quotes the words', () => {
    const v = verdictFor({ value: NOT_DEVELOPER, evidence: 'Associate Knowledge Manager' });
    expect(v.verdict).toBe('not_developer');
    expect(v.reason).toContain('"Associate Knowledge Manager"');
  });

  it('not_developer with no words quoted still says so, never an empty reason', () => {
    const v = verdictFor({ value: NOT_DEVELOPER, evidence: null });
    expect(v.verdict).toBe('not_developer');
    expect(v.reason).toMatch(/no words/);
  });

  it('a role not stated is kept as developer, and the reason says the role was not stated', () => {
    const v = verdictFor({ value: NOT_STATED, evidence: null });
    expect(v.verdict).toBe('developer');
    expect(v.reason).toMatch(/role not stated/);
  });
});
