import { EXTENSION_REDIRECT_URI } from '@jobfily/shared';
import { type McpEndpoints, sameResource } from './resource.js';
import { EXTENSION_SCOPE, type McpScope, parseScope, words } from './scopes.js';

export type Access =
  | { ok: true; scopes: McpScope[]; resource: string }
  | { ok: false; error: 'invalid_scope' | 'invalid_target'; description: string };

/**
 * What a token may be for (ADR 018). There are two resources (RFC 8707), and a token is for one:
 * - the MCP server, for assistants: any of their scopes, all of them when none is named; also when the
 *   request names no resource;
 * - Autofill, for the Jobfily extension only: the one scope `autofill`, which must be asked for, sent
 *   to the extension's own redirect URI, which no other program can receive.
 */
export function judgeAccess(
  asked: { scope: string | undefined; resource: string | undefined; redirectUri: string },
  endpoints: McpEndpoints,
): Access {
  const refuse = (error: 'invalid_scope' | 'invalid_target', description: string) =>
    ({ ok: false, error, description }) as const;

  if (asked.resource !== undefined && sameResource(asked.resource, endpoints.autofillResource)) {
    if (asked.redirectUri !== EXTENSION_REDIRECT_URI)
      return refuse('invalid_target', 'only the Jobfily extension may ask for this resource');
    const scopes = new Set(words(asked.scope));
    if (scopes.size !== 1 || !scopes.has(EXTENSION_SCOPE))
      return refuse('invalid_scope', `this resource has one scope: ${EXTENSION_SCOPE}`);
    return { ok: true, scopes: [EXTENSION_SCOPE], resource: endpoints.autofillResource };
  }

  if (asked.resource !== undefined && !sameResource(asked.resource, endpoints.resource))
    return refuse('invalid_target', `resource must be this server: ${endpoints.resource}`);
  const scope = parseScope(asked.scope);
  if (!scope.ok) return refuse('invalid_scope', `unknown scope: ${scope.unknown.join(' ')}`);
  return { ok: true, scopes: scope.scopes, resource: endpoints.resource };
}
