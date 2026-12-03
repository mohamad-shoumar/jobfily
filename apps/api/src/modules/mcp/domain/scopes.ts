/**
 * What an assistant connected through MCP may do. A token carries the scopes the user agreed to on
 * the consent page; each tool needs one of them (interface/mcp-tools.ts).
 */
export const MCP_SCOPES = ['shortlist:read', 'shortlist:write'] as const;
export type McpScope = (typeof MCP_SCOPES)[number];

/** What the consent page says each scope lets the assistant do. */
export const SCOPE_DESCRIPTIONS: Record<McpScope, string> = {
  'shortlist:read': 'Read your shortlist, your saved filters and the jobs on it',
  'shortlist:write': 'Change your saved filters, and hide or unhide jobs ("not for me")',
};

const KNOWN = new Set<string>(MCP_SCOPES);

/**
 * A `scope` parameter (space-separated, RFC 6749 section 3.3). None means every scope, which the
 * consent page lists; a scope this server does not have is refused, naming it.
 */
export function parseScope(
  text: string | undefined,
): { ok: true; scopes: McpScope[] } | { ok: false; unknown: string[] } {
  const asked = (text ?? '').split(' ').filter((s) => s !== '');
  if (asked.length === 0) return { ok: true, scopes: [...MCP_SCOPES] };
  const unknown = asked.filter((s) => !KNOWN.has(s));
  if (unknown.length > 0) return { ok: false, unknown: [...new Set(unknown)] };
  return { ok: true, scopes: MCP_SCOPES.filter((s) => asked.includes(s)) };
}

/** Whether the granted scopes include the one a request needs. */
export function grants(granted: readonly string[], needed: McpScope): boolean {
  return granted.includes(needed);
}

export function scopeText(scopes: readonly string[]): string {
  return scopes.join(' ');
}
