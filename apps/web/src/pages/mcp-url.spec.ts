import { describe, expect, it } from 'vitest';
import { claudeCodeCommand, mcpUrl } from './mcp-url';

describe("the MCP address comes from the page's own origin", () => {
  it('is the origin with /api/mcp', () => {
    expect(mcpUrl('https://jobfily.example')).toBe('https://jobfily.example/api/mcp');
    expect(mcpUrl('http://127.0.0.1:5173')).toBe('http://127.0.0.1:5173/api/mcp');
  });

  it('a trailing slash on the origin is not doubled', () => {
    expect(mcpUrl('https://jobfily.example/')).toBe('https://jobfily.example/api/mcp');
  });

  it("Claude Code's command names the same address", () => {
    expect(claudeCodeCommand('https://jobfily.example')).toBe(
      'claude mcp add --transport http jobfily https://jobfily.example/api/mcp',
    );
  });
});
