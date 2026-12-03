/**
 * The consent page to come back to after signing in. Signing in by email opens the link in a new
 * page, so the consent page is remembered in localStorage, for as long as its request lives (10
 * minutes), and given back once. Only a consent page of this site is ever given back.
 */
export const RETURN_TO_KEY = 'jobfily.oauth.returnTo';
const LIFETIME_MS = 10 * 60 * 1000;
const CONSENT_PATH = /^\/oauth\/consent\?request=jfq_[A-Za-z0-9_-]{43}$/;

export function saveReturnTo(storage: Storage, path: string, now: Date): void {
  if (CONSENT_PATH.test(path))
    storage.setItem(RETURN_TO_KEY, JSON.stringify({ path, at: now.toISOString() }));
}

export function takeReturnTo(storage: Storage, now: Date): string | null {
  const raw = storage.getItem(RETURN_TO_KEY);
  if (raw === null) return null;
  storage.removeItem(RETURN_TO_KEY);
  try {
    const { path, at } = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof path !== 'string' || typeof at !== 'string' || !CONSENT_PATH.test(path)) return null;
    const age = now.getTime() - new Date(at).getTime();
    return age >= 0 && age <= LIFETIME_MS ? path : null;
  } catch {
    return null;
  }
}
