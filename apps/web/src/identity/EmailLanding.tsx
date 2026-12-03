import { useEffect, useRef, useState } from 'react';
import type { MeResponse } from '@jobfily/shared';
import { redeemSignInLink } from './api';
import { tokenFromHash } from './link';

/**
 * Where an email link opens. The page posts the token, so a mail scanner that only fetches the link
 * signs no one in and does not use the link up. The token is taken out of the address bar first.
 */
export function EmailLanding({ onSignedIn }: { onSignedIn: (me: MeResponse) => void }) {
  const [failed, setFailed] = useState(false);
  // Read once: a second effect run (React's development double run) must not post the token again.
  const token = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (token.current !== undefined) return;
    token.current = tokenFromHash(window.location.hash);
    window.history.replaceState(null, '', window.location.pathname);
    if (!token.current) {
      setFailed(true);
      return;
    }
    redeemSignInLink(token.current).then(
      (me) => {
        window.history.replaceState(null, '', '/');
        onSignedIn(me);
      },
      () => setFailed(true),
    );
  }, [onSignedIn]);

  if (!failed) return <p>Signing you in…</p>;
  return (
    <section aria-label="Sign-in link">
      <p role="alert">This sign-in link has expired or was already used.</p>
      <p>
        <a href="/">Ask for a new one</a>
      </p>
    </section>
  );
}
