/**
 * The page to come back to after signing in. Signing in by email opens the link in a new page, so the
 * page is remembered in localStorage and given back once. Only a fixed list of this site's pages is
 * ever given back, never another address (open redirect): a consent page, for as long as its request
 * lives (10 minutes), or a page that needs a session, for as long as an email link works (15 minutes).
 */
export const RETURN_TO_KEY = 'jobfily.oauth.returnTo';

const CONSENT_PATH = /^\/oauth\/consent\?request=jfq_[A-Za-z0-9_-]{43}$/;
const CONSENT_LIFETIME_MS = 10 * 60 * 1000;
const PAGES = new Set(['/shortlist', '/tracker', '/hidden', '/account', '/profile', '/welcome']);
/** The welcome steps come back to the one that was open. */
const WELCOME_STEP = /^\/welcome\?step=[a-z]+$/;
const PAGE_LIFETIME_MS = 15 * 60 * 1000;

/** How long a path may be kept; null for one that is never given back. */
function lifetimeOf(path: string): number | null {
  if (CONSENT_PATH.test(path)) return CONSENT_LIFETIME_MS;
  if (PAGES.has(path) || WELCOME_STEP.test(path)) return PAGE_LIFETIME_MS;
  return null;
}

export function saveReturnTo(storage: Storage, path: string, now: Date): void {
  if (lifetimeOf(path) !== null)
    storage.setItem(RETURN_TO_KEY, JSON.stringify({ path, at: now.toISOString() }));
}

function read(storage: Storage, now: Date): string | null {
  const raw = storage.getItem(RETURN_TO_KEY);
  if (raw === null) return null;
  try {
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof path !== 'string' || typeof at !== 'string') return null;
    const lifetime = lifetimeOf(path);
    if (lifetime === null) return null;
    const age = now.getTime() - new Date(at).getTime();
    return age >= 0 && age <= lifetime ? path : null;
  } catch {
    return null;
  }
}

/** The page waiting, if any, left in place. */
export function peekReturnTo(storage: Storage, now: Date): string | null {
  return read(storage, now);
}

/** The page waiting, if any; it is given back once. */
export function takeReturnTo(storage: Storage, now: Date): string | null {
  const path = read(storage, now);
  storage.removeItem(RETURN_TO_KEY);
  return path;
}
