/**
 * The MCP server's and the authorization server's public URLs, all from the app's origin
 * (PUBLIC_BASE_URL). The api is reached under the origin's /api path, like the rest of the web app,
 * so the MCP endpoint, the resource a token is bound to (RFC 8707), is `<origin>/api/mcp`. The issuer
 * is the origin itself, so clients find its metadata at `<origin>/.well-known/oauth-authorization-server`
 * (RFC 8414 section 3.1), and the resource's metadata is at the well-known path with the resource's
 * path inserted (RFC 9728 section 3.1). The web server sends those two well-known paths to the api.
 */
export interface McpEndpoints {
  issuer: string;
  resource: string;
  /** The other resource: the routes the Jobfily extension calls (ADR 018). */
  autofillResource: string;
  resourceMetadata: string;
  authorizationServerMetadata: string;
  authorization: string;
  token: string;
  registration: string;
  revocation: string;
  /** The web app's consent page, where the user approves a client. */
  consentPage: string;
}

export const RESOURCE_PATH = '/api/mcp';
export const AUTOFILL_RESOURCE_PATH = '/api/autofill';

export function mcpEndpoints(appOrigin: string): McpEndpoints {
  return {
    issuer: appOrigin,
    resource: `${appOrigin}${RESOURCE_PATH}`,
    autofillResource: `${appOrigin}${AUTOFILL_RESOURCE_PATH}`,
    resourceMetadata: `${appOrigin}/.well-known/oauth-protected-resource${RESOURCE_PATH}`,
    authorizationServerMetadata: `${appOrigin}/.well-known/oauth-authorization-server`,
    authorization: `${appOrigin}/api/oauth/authorize`,
    token: `${appOrigin}/api/oauth/token`,
    registration: `${appOrigin}/api/oauth/register`,
    revocation: `${appOrigin}/api/oauth/revoke`,
    consentPage: `${appOrigin}/oauth/consent`,
  };
}

/**
 * Whether a `resource` value names this one of the server's two resources. Scheme and host compare in any case and a default
 * port or one trailing slash is the same resource (the MCP spec asks servers to accept those); any
 * other difference, a query or a fragment is another resource.
 */
export function sameResource(given: string, resource: string): boolean {
  let url: URL;
  try {
    url = new URL(given);
  } catch {
    return false;
  }
  if (url.username || url.password || url.search || url.hash || given.includes('#')) return false;
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/$/, '') : url.pathname;
  const expected = new URL(resource);
  return url.origin === expected.origin && path === expected.pathname;
}
