import type { MeResponse } from '@jobfily/shared';
import { createContext, useContext } from 'react';
import { isFailure } from './http';
import { hasUnsavedChanges } from './navigation';

/**
 * Who is signed in: undefined while asking the api, null when no one, 'failed' when the api could not
 * be asked. "Could not ask" never reads as signed out, so an api outage does not send a signed-in
 * user to the sign-in page.
 */
export type Me = MeResponse | null | undefined | 'failed';

/** A one-time message shown on the next page, named for screen readers by its label. */
export interface Notice {
  label: string;
  text: string;
}

export interface Session {
  me: Me;
  /** Signed in (an email link, or after onboarding's first save). */
  signedIn: (me: MeResponse) => void;
  /** Logged out on purpose, or the account was deleted: to the home page, with a notice if given. */
  signedOut: (notice?: Notice) => void;
  /** The session ended while a page used it (a 401): sign in again, then come back here. */
  ended: () => void;
  /** Ask the api again who is signed in. */
  retry: () => void;
}

export const SessionContext = createContext<Session | null>(null);

export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) throw new Error('useSession outside SessionContext');
  return session;
}

/**
 * For a page that needs the session: a failure that says the session ended (401) ends it here too;
 * every other failure is the page's to show. With unsaved changes on the page it stays, and shows that
 * failure too: signing in again, in another tab, loses nothing.
 */
export function useEndOn401(): (error: unknown) => void {
  const { ended } = useSession();
  return (error) => {
    if (isFailure(error, 'signed_out') && !hasUnsavedChanges()) ended();
  };
}
