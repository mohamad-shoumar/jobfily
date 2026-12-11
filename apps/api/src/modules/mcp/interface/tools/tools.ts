import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import type { ToolName } from '../../domain/scopes.js';

/** What a group of tools is registered with. */
export interface Tools {
  server: McpServer;
  /** The access token's user, whom every tool acts for. */
  user: string;
  /** Runs a tool and records its call; a thrown error is the tool's error, never a stack trace. */
  logged<A>(
    tool: ToolName,
    run: (args: A) => Promise<CallToolResult>,
  ): (args: A) => Promise<CallToolResult>;
}

/**
 * A result, once as structured content and once as text: some assistants show their model only the
 * one, some only the other.
 */
export const ok = (value: Record<string, unknown>): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value) }],
  structuredContent: value,
});

/** An error, as a sentence the assistant can act on. */
export const refusal = (message: string): CallToolResult => ({
  isError: true,
  content: [{ type: 'text', text: message }],
});

export const JOB_ID = z.string().min(1).max(20).describe('A job id from search_jobs, e.g. "1234"');
