/**
 * What a connection may do. A token carries the scopes the user agreed to on the consent page.
 * Assistants, connected through MCP, may ask for these; each tool needs one of them (TOOL_SCOPES).
 */
export const ASSISTANT_SCOPES = [
  'shortlist:read',
  'shortlist:write',
  'applications:read',
  'applications:write',
  'profile:read',
  'profile:write',
] as const;

/** The Joblify extension's one scope, which no assistant can have (domain/access.ts, ADR 018). */
export const EXTENSION_SCOPE = 'autofill';

/** Every scope a connection can have: the CHECK lists of migration 0020. */
export const MCP_SCOPES = [...ASSISTANT_SCOPES, EXTENSION_SCOPE] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

/** What the consent page says each scope allows. */
export const SCOPE_DESCRIPTIONS: Record<McpScope, string> = {
  'shortlist:read': 'Read your shortlist, your saved filters and the jobs on it',
  'shortlist:write': 'Change your saved filters, and hide or unhide jobs ("not for me")',
  'applications:read':
    'Read your tracker: the jobs you saved or applied to, their stages, the questions of their application forms and the answers kept for them',
  'applications:write':
    'Save jobs to your tracker, move them (to applied, for example), and save draft answers for a job’s application form',
  'profile:read':
    'Read your work history and the text of your CV, with the name and contact details in it',
  'profile:write': 'Replace your work history',
  autofill:
    'Fill application forms for you: read your profile answers, work history, saved answers and CV, save the answers you choose to keep, and update your tracker. It never submits a form.',
};

const FOR_ASSISTANTS = new Set<string>(ASSISTANT_SCOPES);

/** The scopes named in a `scope` parameter (space-separated, RFC 6749 section 3.3). */
export const words = (text: string | undefined): string[] =>
  (text ?? '').split(' ').filter((s) => s !== '');

/**
 * The scopes an assistant asks for. None named means every scope an assistant may have, which the
 * consent page lists; one it may not have is refused, naming it.
 */
export function parseScope(
  text: string | undefined,
): { ok: true; scopes: McpScope[] } | { ok: false; unknown: string[] } {
  const asked = words(text);
  if (asked.length === 0) return { ok: true, scopes: [...ASSISTANT_SCOPES] };
  const unknown = asked.filter((s) => !FOR_ASSISTANTS.has(s));
  if (unknown.length > 0) return { ok: false, unknown: [...new Set(unknown)] };
  return { ok: true, scopes: ASSISTANT_SCOPES.filter((s) => asked.includes(s)) };
}

/** Whether the granted scopes include the one a request needs. */
export function grants(granted: readonly string[], needed: string): boolean {
  return granted.includes(needed);
}

export function scopeText(scopes: readonly string[]): string {
  return scopes.join(' ');
}

/** The scope each MCP tool needs. A tool not listed here does not exist. */
export const TOOL_SCOPES = {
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
} as const satisfies Record<string, McpScope>;
export type ToolName = keyof typeof TOOL_SCOPES;

/** The scope a tool call needs; null when there is no such tool. */
export function scopeForTool(name: unknown): McpScope | null {
  return typeof name === 'string' && Object.hasOwn(TOOL_SCOPES, name)
    ? TOOL_SCOPES[name as ToolName]
    : null;
}
