/**
 * Joblify's MCP address: the app's own origin with /api/mcp (ADR 014), so it is right on any host
 * without a setting.
 */
export function mcpUrl(origin: string): string {
  return `${origin.replace(/\/+$/, '')}/api/mcp`;
}

/** The command that adds Joblify to Claude Code. */
export function claudeCodeCommand(origin: string): string {
  return `claude mcp add --transport http jobfily ${mcpUrl(origin)}`;
}
