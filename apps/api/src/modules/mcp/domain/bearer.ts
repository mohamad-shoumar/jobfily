/** "Bearer <token>" (RFC 6750 section 2.1); the scheme in any case. Anything else is no token. */
export function bearerToken(header: unknown): string | null {
  if (typeof header !== 'string') return null;
  const match = /^bearer +([A-Za-z0-9\-._~+/]+=*)$/i.exec(header);
  return match ? match[1]! : null;
}

export interface Challenge {
  /** The protected resource metadata URL (RFC 9728 section 5.1). */
  resourceMetadata: string;
  /** The scopes to ask for (MCP spec: scope selection). */
  scope: string;
  error?: 'invalid_token' | 'insufficient_scope' | 'invalid_request';
  description?: string;
}

/** A quoted-string value: a quote or backslash inside is escaped, so it cannot end the value early. */
const quoted = (value: string) => `"${value.replace(/[\\"]/g, (c) => `\\${c}`)}"`;

/** The WWW-Authenticate value of a 401 or 403 from /mcp (RFC 6750 section 3, RFC 9728 section 5.1). */
export function bearerChallenge(challenge: Challenge): string {
  const params: string[] = [];
  if (challenge.error) params.push(`error=${quoted(challenge.error)}`);
  if (challenge.description) params.push(`error_description=${quoted(challenge.description)}`);
  params.push(`resource_metadata=${quoted(challenge.resourceMetadata)}`);
  params.push(`scope=${quoted(challenge.scope)}`);
  return `Bearer ${params.join(', ')}`;
}
