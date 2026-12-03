import type { HealthResponse, MeResponse, SavedFiltersResponse } from '@jobfily/shared';
import { type ReactNode, useCallback, useEffect, useState } from 'react';
import { getHealth, pingWorker } from './health/api';
import { pollUntil } from './health/poll';
import { answerFor, describeAnswer } from './health/round-trip';
import { Account } from './identity/Account';
import { getMe } from './identity/api';
import { EmailLanding } from './identity/EmailLanding';
import { SignIn } from './identity/SignIn';
import { getSavedFilters } from './me/api';
import { Onboarding } from './me/Onboarding';
import { Consent, CONSENT_PATH } from './oauth/Consent';
import { takeReturnTo } from './oauth/return-to';
import { MyShortlist, Shortlist } from './shortlist/Shortlist';

/** The email link's page (EMAIL_LINK_PATH in the api). */
const EMAIL_LANDING = '/sign-in/email';

/** Who is signed in: undefined while asking the api, null when no one. */
function useMe() {
  const [me, setMe] = useState<MeResponse | null | undefined>(undefined);
  useEffect(() => {
    if (window.location.pathname === EMAIL_LANDING) return;
    getMe().then(setMe, () => setMe(null));
  }, []);
  return [me, setMe] as const;
}

/**
 * The page the address's # names: the health check (#/), the shortlist (#/shortlist), or any other
 * (the home page: your shortlist when signed in, the health check when not). An email link's
 * "#token=..." is the home page, so signing in lands on your shortlist, or onboarding.
 */
const page = (): 'home' | 'health' | 'shortlist' =>
  window.location.hash === '#/shortlist'
    ? 'shortlist'
    : window.location.hash === '#/'
      ? 'health'
      : 'home';

/**
 * The signed-in user's saved filters: undefined while asking, null when none are saved yet (the api
 * answered 404), 'failed' when the api could not be asked, which must never read as "none saved":
 * onboarding would then overwrite the filters the user has.
 */
function useSavedFilters(me: MeResponse | null | undefined) {
  const [state, setState] = useState<{
    email: string;
    saved: SavedFiltersResponse | null | 'failed';
  } | null>(null);
  const email = me?.email;
  useEffect(() => {
    if (email === undefined) return;
    getSavedFilters().then(
      (saved) => setState({ email, saved }),
      () => setState({ email, saved: 'failed' }),
    );
  }, [email]);
  const saved = email !== undefined && state?.email === email ? state.saved : undefined;
  const setSaved = useCallback(
    (saved: SavedFiltersResponse) => email !== undefined && setState({ email, saved }),
    [email],
  );
  return [saved, setSaved] as const;
}

/**
 * Sign-in, or the signed-in shell; then the page. A signed-in user who has saved no filters yet is
 * asked for them first (onboarding); one who has goes straight to their shortlist. Signed out, the
 * shortlist page is the public catalog search.
 */
export function App() {
  const [me, setMe] = useMe();
  const signedIn = useCallback((who: MeResponse) => setMe(who), [setMe]);
  const [landing, setLanding] = useState(() => window.location.pathname === EMAIL_LANDING);
  const consent = window.location.pathname === CONSENT_PATH;
  // Signed in after an assistant sent you to the consent page: back to it (oauth/return-to.ts).
  useEffect(() => {
    if (!me || landing || consent) return;
    const back = takeReturnTo(window.localStorage, new Date());
    if (back) window.location.assign(back);
  }, [me, landing, consent]);
  const [current, setCurrent] = useState(page);
  const [saved, setSaved] = useSavedFilters(landing ? undefined : me);
  useEffect(() => {
    const onHash = () => setCurrent(page());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  let content: ReactNode;
  if (consent && !landing) content = <Consent me={me} />;
  else if (landing || current === 'health' || (current === 'home' && !me)) content = <Health />;
  else if (!me) content = me === null ? <Shortlist /> : null;
  else if (saved === undefined) content = <p>Loading your shortlist…</p>;
  else if (saved === 'failed')
    content = <p role="alert">Could not load your saved filters. Please reload the page.</p>;
  else if (saved === null) content = <Onboarding onSaved={setSaved} />;
  else content = <MyShortlist saved={saved} onSaved={setSaved} />;

  return (
    <main>
      <h1>Jobfily</h1>
      {landing ? (
        <EmailLanding
          onSignedIn={(who) => {
            setLanding(false);
            signedIn(who);
          }}
        />
      ) : me ? (
        <Account me={me} onSignedOut={() => setMe(null)} />
      ) : me === null && !consent ? (
        <SignIn />
      ) : null}
      <nav>
        <a href="#/">Health</a> <a href="#/shortlist">Shortlist</a>
      </nav>
      {content}
    </main>
  );
}

/** Shows GET /health and proves the api → queue → worker round trip with one button. */
function Health() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [pingResult, setPingResult] = useState('');
  const [pinging, setPinging] = useState(false);

  useEffect(() => {
    getHealth().then(setHealth, (error: unknown) => setHealthError(String(error)));
  }, []);

  async function ping() {
    setPinging(true);
    setPingResult('queued, waiting for the worker…');
    try {
      const { jobId } = await pingWorker();
      const answered = await pollUntil(getHealth, (h) => answerFor(h, jobId) !== null, {
        intervalMs: 500,
        timeoutMs: 20_000,
      });
      setHealth(answered);
      setPingResult(describeAnswer(answerFor(answered, jobId)!));
    } catch (error) {
      setPingResult(`no answer: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setPinging(false);
    }
  }

  const last = health?.queueRoundTrip;
  return (
    <>
      <section aria-label="Health">
        {healthError && <p>Could not reach the api: {healthError}</p>}
        {health && (
          <>
            <p>API: {health.status}</p>
            <p>Database: {health.database}</p>
            <p>
              Last queue round trip:{' '}
              {last ? `job ${last.jobId}, ${describeAnswer(last)}` : 'none yet'}
            </p>
          </>
        )}
      </section>
      <button type="button" onClick={ping} disabled={pinging}>
        Ping worker
      </button>
      <p role="status" aria-label="Ping result">
        {pingResult}
      </p>
    </>
  );
}
