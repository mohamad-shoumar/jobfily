const LINK_TOKEN = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/;

/**
 * The token of an email link, from the page's fragment ("#token=..."). The fragment never reaches a
 * server, so the token is not in any access log or Referer header.
 */
export function tokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  return token !== null && LINK_TOKEN.test(token) ? token : null;
}

/** A notice for the sign-in page, from the query string the api's Google callback redirected with. */
export function signInNotice(search: string): string | null {
  return new URLSearchParams(search).get('sign_in') === 'failed'
    ? 'Google sign-in did not finish. Please try again.'
    : null;
}
