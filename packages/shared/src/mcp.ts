import { z } from 'zod';

/**
 * The MCP authorization pages of the web app (ADR 014): the consent page and the account's list of
 * connected assistants.
 */

/** What a connection may do. `autofill` is the Joblify extension's alone, the others assistants'. */
export const McpScope = z.enum([
  'shortlist:read',
  'shortlist:write',
  'applications:read',
  'applications:write',
  'profile:read',
  'profile:write',
  'autofill',
]);
export type McpScope = z.infer<typeof McpScope>;

/** GET /oauth/requests/:id: what an assistant asks for, for the consent page. */
export const ConsentResponse = z.object({
  client: z.object({
    id: z.string(),
    /** registered: the client gave its own name; metadata_document: read from `domain`. */
    kind: z.enum(['registered', 'metadata_document']),
    name: z.string().nullable(),
    uri: z.string().nullable(),
    /** The domain this server read the client's metadata document from; null for a registered client. */
    domain: z.string().nullable(),
  }),
  redirectUri: z.string(),
  /** Where the browser goes with the code when the user approves. */
  redirectHost: z.string(),
  /** Every redirect URI is this computer: anything running on it could pose as the client. */
  loopbackOnly: z.boolean(),
  scopes: z.array(z.object({ scope: McpScope, description: z.string() })),
});
export type ConsentResponse = z.infer<typeof ConsentResponse>;

/** POST /oauth/requests/:id/approve and /deny: where the browser goes next. */
export const ConsentAnswer = z.object({ redirectTo: z.string() });
export type ConsentAnswer = z.infer<typeof ConsentAnswer>;

/**
 * GET /me/connections: the assistants and the extension the user connected, newest first. An expired one can no longer
 * be used (its sign-in ran out) and stays listed until the user disconnects it.
 */
export const ConnectionsResponse = z.object({
  connections: z.array(
    z.object({
      id: z.string(),
      clientId: z.string(),
      clientKind: z.enum(['registered', 'metadata_document']),
      clientName: z.string().nullable(),
      scopes: z.array(McpScope),
      connectedAt: z.string(),
      expired: z.boolean(),
    }),
  ),
});
export type ConnectionsResponse = z.infer<typeof ConnectionsResponse>;
