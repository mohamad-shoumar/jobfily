import { redirectUriMatches } from './redirect-uri.js';
import { sameResource } from './resource.js';
import { type McpScope, parseScope } from './scopes.js';

/** The query of an authorization request as the web framework parsed it: a repeated one is a list. */
export type AuthorizationParams = Record<string, unknown>;

/** An accepted authorization request, kept until the user approves or denies it. */
export interface AuthorizationRequest {
  codeChallenge: string;
  scopes: McpScope[];
  /** The resource the token will be bound to: always this server's MCP endpoint. */
  resource: string;
  /** Sent back unchanged with the answer; null when the client sent none. */
  state: string | null;
}

export type AuthorizationError =
  | 'invalid_request'
  | 'unsupported_response_type'
  | 'invalid_scope'
  | 'invalid_target'
  | 'access_denied';

/** A PKCE challenge: base64url of a SHA-256 is 43 characters; RFC 7636 allows 43 to 128 of these. */
const CHALLENGE = /^[A-Za-z0-9._~-]{43,128}$/;
const MAX_STATE = 1000;

/** A state this server can keep and send back: not too long, and no NUL, which Postgres cannot store. */
const keepable = (state: string) => state.length <= MAX_STATE && !state.includes('\u0000');

/** One value of a parameter: undefined when absent, null when repeated or not text. */
function one(params: AuthorizationParams, name: string): string | undefined | null {
  const value = params[name];
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : null;
}

/**
 * The redirect URI, checked first: until it is known to be the client's, no error may be sent to it
 * (RFC 6749 section 4.1.2.1), so these failures are shown to the user instead. It is required, and
 * must match one the client registered.
 */
export function checkRedirectUri(
  params: AuthorizationParams,
  registered: readonly string[],
): { ok: true; redirectUri: string } | { ok: false; description: string } {
  const uri = one(params, 'redirect_uri');
  if (uri === undefined) return { ok: false, description: 'redirect_uri is missing' };
  if (uri === null) return { ok: false, description: 'redirect_uri must be given once' };
  if (!redirectUriMatches(registered, uri))
    return { ok: false, description: 'redirect_uri is not one this client registered' };
  return { ok: true, redirectUri: uri };
}

/**
 * The rest of an authorization request, once its redirect URI is trusted; each failure goes back to
 * the client with its `state`. Authorization code with PKCE S256 only; the scopes this server has;
 * and a resource (RFC 8707) that is this server's MCP endpoint. A client that names no resource gets
 * a token bound to this server all the same.
 */
export function checkAuthorizationRequest(
  params: AuthorizationParams,
  resource: string,
):
  | { ok: true; request: AuthorizationRequest }
  | { ok: false; error: AuthorizationError; description: string; state: string | null } {
  const rawState = one(params, 'state');
  const state = typeof rawState === 'string' && keepable(rawState) ? rawState : null;
  const fail = (error: AuthorizationError, description: string) =>
    ({ ok: false, error, description, state }) as const;

  if (rawState === null || (typeof rawState === 'string' && !keepable(rawState)))
    return fail('invalid_request', `state must be given once, at most ${MAX_STATE} characters`);
  for (const name of [
    'response_type',
    'code_challenge',
    'code_challenge_method',
    'scope',
    'resource',
  ])
    if (one(params, name) === null) return fail('invalid_request', `${name} must be given once`);

  if (one(params, 'response_type') !== 'code')
    return fail('unsupported_response_type', 'response_type must be code');
  const challenge = one(params, 'code_challenge');
  if (typeof challenge !== 'string' || !CHALLENGE.test(challenge))
    return fail('invalid_request', 'code_challenge is required (PKCE)');
  if (one(params, 'code_challenge_method') !== 'S256')
    return fail('invalid_request', 'code_challenge_method must be S256');

  const scope = parseScope(one(params, 'scope') ?? undefined);
  if (!scope.ok) return fail('invalid_scope', `unknown scope: ${scope.unknown.join(' ')}`);

  const asked = one(params, 'resource');
  if (typeof asked === 'string' && !sameResource(asked, resource))
    return fail('invalid_target', `resource must be this server: ${resource}`);

  return { ok: true, request: { codeChallenge: challenge, scopes: scope.scopes, resource, state } };
}

/** The redirect URI with the answer's parameters added to its own query; null values left out. */
export function redirectWith(redirectUri: string, params: Record<string, string | null>): string {
  const url = new URL(redirectUri);
  for (const [name, value] of Object.entries(params))
    if (value !== null) url.searchParams.append(name, value);
  return url.toString();
}
