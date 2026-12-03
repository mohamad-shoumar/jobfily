import type { HealthResponse } from '@jobfily/shared';
import { useEffect, useState } from 'react';
import { getHealth, pingWorker } from './health/api';
import { pollUntil } from './health/poll';
import { answerFor, describeAnswer } from './health/round-trip';
import { Shortlist } from './shortlist/Shortlist';

const page = (): 'health' | 'shortlist' =>
  window.location.hash === '#/shortlist' ? 'shortlist' : 'health';

/** Two pages, chosen by the address's #: the health check (#/) and the shortlist (#/shortlist). */
export function App() {
  const [current, setCurrent] = useState(page);
  useEffect(() => {
    const onHash = () => setCurrent(page());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  return (
    <main>
      <h1>Jobfily</h1>
      <nav>
        <a href="#/">Health</a> <a href="#/shortlist">Shortlist</a>
      </nav>
      {current === 'shortlist' ? <Shortlist /> : <Health />}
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
