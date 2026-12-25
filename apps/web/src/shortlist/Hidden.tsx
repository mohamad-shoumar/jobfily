import type { HiddenJobsResponse } from '@jobfily/shared';
import { useEffect, useRef, useState } from 'react';
import { getHiddenJobs, unhideJob } from '../me/api';
import { Link } from '../navigation';
import { PATHS } from '../routes';
import { useEndOn401 } from '../session';
import { focusIfLost } from '../ui/focus';
import { Loading, Problem } from '../ui/states';
import { useLoad } from '../ui/use-load';
import { formatMoment } from './format';

type HiddenJob = HiddenJobsResponse['jobs'][number];

/** The jobs you marked "not for me", newest first, each with Show again (GET /me/jobs/hidden). */
export function Hidden() {
  const endOn401 = useEndOn401();
  const { data: jobs, error, loading, reload, set } = useLoad(getHiddenJobs);
  const [busy, setBusy] = useState<string | null>(null);
  const [shown, setShown] = useState<string | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  const list = useRef<HTMLUListElement>(null);
  // Where the last job shown again was: the keyboard goes on to the one that took its place.
  const [gap, setGap] = useState<{ at: number } | null>(null);

  useEffect(() => {
    if (!gap) return;
    const buttons = list.current?.querySelectorAll('button') ?? [];
    focusIfLost(buttons[Math.min(gap.at, buttons.length - 1)]);
  }, [gap]);

  async function showAgain(job: HiddenJob) {
    if (busy !== null) return;
    setBusy(job.id);
    setFailed(null);
    setShown(null);
    try {
      await unhideJob(job.id);
      set((jobs ?? []).filter((j) => j.id !== job.id));
      setGap({ at: (jobs ?? []).indexOf(job) });
      setShown(job.title);
    } catch (e) {
      endOn401(e);
      setFailed(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="stack narrow">
      <header className="page-head">
        <h1>Jobs you hid</h1>
        <p className="lead">
          Jobs you marked &ldquo;not for me&rdquo;. They stay off{' '}
          <Link to={PATHS.shortlist}>your shortlist</Link> until you show them again.
        </p>
      </header>
      {shown && (
        <p role="status" aria-label="Shown again" className="notice">
          <span className="break">{shown}</span> is back on your shortlist, when it fits your
          filters.
        </p>
      )}
      {failed !== null && <Problem error={failed} />}
      {error ? (
        <Problem error={error} onRetry={reload} />
      ) : loading || jobs === undefined ? (
        <Loading>Loading the jobs you hid…</Loading>
      ) : jobs.length === 0 ? (
        <p className="state-empty muted">You have not hidden any jobs.</p>
      ) : (
        <ul ref={list} aria-label="Hidden jobs" className="job-list">
          {jobs.map((job) => (
            <li key={job.id}>
              <article aria-label={job.title} className="job-row">
                <div className="job-main">
                  <h2 className="job-title">{job.title}</h2>
                  <p className="job-meta">
                    <span className="job-company">{job.company}</span>
                    <span>Hidden {formatMoment(job.hiddenAt)}</span>
                  </p>
                </div>
                <div className="row-actions">
                  <button
                    type="button"
                    aria-label={`Show again: ${job.title}`}
                    aria-disabled={busy !== null}
                    aria-busy={busy === job.id}
                    onClick={() => void showAgain(job)}
                  >
                    Show again
                  </button>
                </div>
              </article>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
