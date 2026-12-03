const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Whether a request method may change state, so needs the CSRF check. */
export function changesState(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase());
}

/**
 * The CSRF check for cookie-authenticated requests: the browser's Origin header must be exactly the
 * app's origin (PUBLIC_BASE_URL). A browser always sends Origin on a cross-site POST, PUT, PATCH or
 * DELETE and on a same-origin fetch that is not a GET, so a missing one is refused too. Together with
 * SameSite=Lax this stops another site from acting with the user's session.
 */
export function sameOrigin(origin: string | string[] | undefined, appOrigin: string): boolean {
  return typeof origin === 'string' && origin === appOrigin;
}
