/** The value of one cookie in a Cookie header, or undefined. The first wins when a name repeats. */
export function cookieIn(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const pair of header.split(';')) {
    const at = pair.indexOf('=');
    if (at === -1) continue;
    if (pair.slice(0, at).trim() === name) return pair.slice(at + 1).trim();
  }
  return undefined;
}

/**
 * A Set-Cookie value. Every Jobfily cookie is httpOnly (no script can read it), SameSite=Lax (not
 * sent on cross-site POSTs, sent on the top-level GET back from Google) and path /; Secure whenever
 * the app is served over https, which the config requires everywhere but localhost.
 */
export function setCookie(
  name: string,
  value: string,
  options: { maxAgeSeconds: number; secure: boolean },
): string {
  const maxAge = Math.max(0, Math.floor(options.maxAgeSeconds));
  const parts = [`${name}=${value}`, 'Path=/', `Max-Age=${maxAge}`, 'HttpOnly', 'SameSite=Lax'];
  if (options.secure) parts.push('Secure');
  return parts.join('; ');
}

/** A Set-Cookie value that removes the cookie. */
export function clearCookie(name: string, options: { secure: boolean }): string {
  return setCookie(name, '', { maxAgeSeconds: 0, secure: options.secure });
}

/**
 * The session cookie's name. Over https it takes the __Host- prefix: the browser then accepts it only
 * with Secure, path / and no Domain, so no subdomain can set or shadow it.
 */
export function sessionCookieName(secure: boolean): string {
  return secure ? '__Host-jobfily_session' : 'jobfily_session';
}
