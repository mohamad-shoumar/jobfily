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

export const JOB_ID = z
  .string()
  .min(1)
  .max(20)
  .describe('A job id from search_jobs or list_applications, e.g. "1234"');

export const noJob = (jobId: string) =>
  `No job ${jobId} was found. Use an id from search_jobs or list_applications.`;

export const HIDDEN_JOB =
  'The user marked this job "not for me", so nothing was saved. If they changed their mind, unhide_job brings it back.';

/** The fields that say something: null and undefined are left out, which costs the assistant nothing. */
export const withoutBlanks = (row: object): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(row).filter(([, value]) => value !== null && value !== undefined),
  );

/** What is wrong with the arguments, each field by name; never their text. */
export function problemsIn({ issues }: z.ZodError): string {
  const lines = issues.slice(0, 10).map((i) => `${i.path.map(String).join('.')}: ${i.message}`);
  const more = issues.length - lines.length;
  return [...lines, ...(more > 0 ? [`and ${more} more`] : [])].join('; ');
}
