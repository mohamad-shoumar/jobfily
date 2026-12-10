import { useCallback, useEffect, useRef, useState } from 'react';
import { isFailure } from '../http';
import { Link, navigate } from '../navigation';
import { PATHS } from '../routes';
import { useSession } from '../session';
import { Loading, Problem } from '../ui/states';
import { redeemSignInLink } from './api';
import { tokenFromHash } from './link';
import { takeReturnTo } from './return-to';

/**
 * Where an email link opens. The page posts the token, so a mail scanner that only fetches the link
 * signs no one in and does not use the link up. The token is taken out of the address bar first.
 * Signed in, it goes back to the page that asked for sign-in, else to the shortlist (onboarding for
 * a new account). Only a link the api refused is called expired or used: when the api could not be
 * asked, the link may still work, so it is kept for Try again.
 */
export function EmailLanding() {
  const { signedIn, retry } = useSession();
  const [failed, setFailed] = useState<'link' | { error: unknown } | null>(null);
  // Read once: a second effect run (React's development double run) must not post the token again.
  const token = useRef<string | null | undefined>(undefined);

  const redeem = useCallback(() => {
    if (!token.current) {
      setFailed('link');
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
      (error: unknown) => {
        setFailed(isFailure(error, 'refused') ? 'link' : { error });
        // Not signed in by this link: ask who is signed in, for the header.
        retry();
      },
    );
  }, [signedIn, retry]);

  useEffect(() => {
    if (token.current !== undefined) return;
    token.current = tokenFromHash(window.location.hash);
    window.history.replaceState(null, '', window.location.pathname);
    redeem();
  }, [redeem]);

  // A newer link opened in this same tab changes only the fragment, which loads nothing by itself.
  useEffect(() => {
    const reload = () => window.location.reload();
    window.addEventListener('hashchange', reload);
    return () => window.removeEventListener('hashchange', reload);
  }, []);

  if (failed === null) return <Loading>Signing you in…</Loading>;
  if (failed !== 'link')
    return (
      <Problem
        error={failed.error}
        onRetry={() => {
          setFailed(null);
          redeem();
        }}
      />
    );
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
