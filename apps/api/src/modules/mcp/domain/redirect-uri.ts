/** Loopback hosts a native client (Claude Code, the SDK's own) listens on. */
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

function parse(uri: string): URL | null {
  try {
    return new URL(uri);
  } catch {
    return null;
  }
}

const isLoopback = (url: URL) => url.protocol === 'http:' && LOOPBACK.has(url.hostname);

/**
 * A redirect URI a client may register: https, or http on a loopback address (the MCP spec's
 * communication security rule), with no fragment and no user info. Custom schemes are refused.
 */
export function acceptableRedirectUri(uri: string): boolean {
  const url = parse(uri);
  if (!url || url.hash || uri.includes('#') || url.username || url.password) return false;
  return url.protocol === 'https:' || isLoopback(url);
}

/**
 * Whether the redirect URI of a request is one the client registered: compared exactly, as a string.
 * The one exception is a loopback URI, which matches on any port (RFC 8252 section 7.3): a native
 * client listens on a port the system picks for each sign-in.
 */
export function redirectUriMatches(registered: readonly string[], given: string): boolean {
  if (registered.includes(given)) return true;
  const url = parse(given);
  if (!url || !isLoopback(url)) return false;
  return registered.some((uri) => {
    const r = parse(uri);
    return (
      r !== null &&
      isLoopback(r) &&
      r.hostname === url.hostname &&
      r.pathname === url.pathname &&
      r.search === url.search
    );
  });
}

/** The host the code goes to, which the consent page shows (MCP spec: client ID metadata security). */
export function redirectHost(uri: string): string {
  return parse(uri)?.hostname ?? uri;
}

/** Every redirect URI is this computer: anything running on it could pose as the client. */
export function loopbackOnly(uris: readonly string[]): boolean {
  return (
    uris.length > 0 &&
    uris.every((uri) => {
      const url = parse(uri);
      return url !== null && isLoopback(url);
    })
  );
}
