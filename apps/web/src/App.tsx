import type { HealthResponse, MeResponse } from '@jobfily/shared';
import { useCallback, useEffect, useState } from 'react';
import { getHealth, pingWorker } from './health/api';
import { pollUntil } from './health/poll';
import { answerFor, describeAnswer } from './health/round-trip';
import { Account } from './identity/Account';
import { getMe } from './identity/api';
import { EmailLanding } from './identity/EmailLanding';
import { SignIn } from './identity/SignIn';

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

/** Sign-in, or the signed-in shell; then the api's health and the queue round trip. */
export function App() {
  const [me, setMe] = useMe();
  const signedIn = useCallback((who: MeResponse) => setMe(who), [setMe]);
  const [landing, setLanding] = useState(() => window.location.pathname === EMAIL_LANDING);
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
      ) : me === null ? (
        <SignIn />
      ) : null}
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
    </main>
  );
}
