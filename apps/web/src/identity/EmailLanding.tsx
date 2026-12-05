import { useEffect, useRef, useState } from 'react';
import { Link, navigate } from '../navigation';
import { PATHS } from '../routes';
import { useSession } from '../session';
import { Loading } from '../ui/states';
import { redeemSignInLink } from './api';
import { tokenFromHash } from './link';
import { takeReturnTo } from './return-to';

/**
 * Where an email link opens. The page posts the token, so a mail scanner that only fetches the link
 * signs no one in and does not use the link up. The token is taken out of the address bar first.
 * Signed in, it goes back to the page that asked for sign-in, else to the shortlist (onboarding for
 * a new account).
 */
export function EmailLanding() {
  const { signedIn, retry } = useSession();
  const [failed, setFailed] = useState(false);
  // Read once: a second effect run (React's development double run) must not post the token again.
  const token = useRef<string | null | undefined>(undefined);

  useEffect(() => {
    if (token.current !== undefined) return;
    token.current = tokenFromHash(window.location.hash);
    window.history.replaceState(null, '', window.location.pathname);
    if (!token.current) {
      setFailed(true);
      retry();
      return;
    }
    redeemSignInLink(token.current).then(
      (me) => {
        const back = takeReturnTo(window.localStorage, new Date());
        signedIn(me);
        if (back?.startsWith(PATHS.consent)) window.location.assign(back);
        else navigate(back ?? PATHS.shortlist, { replace: true });
      },
      () => {
        setFailed(true);
        // Not signed in by this link: ask who is signed in, for the header.
        retry();
      },
    );
  }, [signedIn, retry]);

  if (!failed) return <Loading>Signing you in…</Loading>;
  return (
    <section aria-label="Sign-in link" className="narrow">
      <h1>This link does not work</h1>
      <p role="alert">This sign-in link has expired or was already used.</p>
      <p>
        <Link to={PATHS.sign_in}>Ask for a new one</Link>
      </p>
    </section>
  );
}
