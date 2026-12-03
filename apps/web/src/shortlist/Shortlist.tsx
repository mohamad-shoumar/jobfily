import {
  HIDE_REASONS,
  type HideReason,
  type MyShortlistResponse,
  type SavedFiltersResponse,
  type ShortlistJob,
} from '@jobfily/shared';
import { type FormEvent, useCallback, useEffect, useState } from 'react';
import { getMyShortlist, hideJob, Refusal, saveFilters, unhideJob } from '../me/api';
import { getShortlist, ShortlistRefusal } from './api';
import { describeNotStated, describeReason } from './describe';
import { FilterFields } from './FilterFields';
import {
  EMPTY_FORM,
  fromSaved,
  HIDE_REASON_NAMES,
  type ShortlistForm,
  type ShortlistQueryInput,
  toQuery,
  toSaved,
} from './form';

const describeError = (error: unknown): string =>
  error instanceof ShortlistRefusal || error instanceof Refusal
    ? error.problems.join('; ')
    : String(error);

/** "Not for me": a reason from the list and an optional note, then Hide. */
function NotForMe({
  job,
  onHide,
}: {
  job: ShortlistJob;
  onHide: (job: ShortlistJob, reason: HideReason, note: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<HideReason | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)}>
        Not for me
      </button>
    );
  return (
    <form
      aria-label="Not for me"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason === '') return;
        setBusy(true);
        void onHide(job, reason, note).finally(() => setBusy(false));
      }}
    >
      <label>
        Why
        <select value={reason} onChange={(e) => setReason(e.target.value as HideReason | '')}>
          <option value="">Pick a reason</option>
          {HIDE_REASONS.map((r) => (
            <option key={r} value={r}>
              {HIDE_REASON_NAMES[r]}
            </option>
          ))}
        </select>
      </label>
      <label>
        Note (optional)
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      <button type="submit" disabled={reason === '' || busy}>
        Hide
      </button>
      <button type="button" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </form>
  );
}

function JobCard({
  job,
  onHide,
}: {
  job: ShortlistJob;
  onHide?: (job: ShortlistJob, reason: HideReason, note: string) => Promise<void>;
}) {
  const notStated = describeNotStated(job.notStated);
  return (
    <li>
      <article aria-label={job.title}>
        <h3>
          {job.url ? (
            <a href={job.url} target="_blank" rel="noreferrer noopener">
              {job.title}
            </a>
          ) : (
            job.title
          )}
        </h3>
        <p>{job.company}</p>
        <ul aria-label="Reasons">
          {job.reasons.map((reason) => (
            <li key={reason.filter}>{describeReason(reason)}</li>
          ))}
        </ul>
        {job.matchedSkills.length > 0 && (
          <p aria-label="Your skills it names">
            Your skills: {job.matchedSkills.map((s) => s.name).join(', ')}
          </p>
        )}
        {notStated && <p aria-label="Not stated">{notStated}</p>}
        {onHide && <NotForMe job={job} onHide={onHide} />}
      </article>
    </li>
  );
}

/** The public shortlist: filters, then the ranked jobs, each with the reasons it is there (ADR 005). */
export function Shortlist() {
  const [form, setForm] = useState<ShortlistForm>(EMPTY_FORM);
  const [query, setQuery] = useState<ShortlistQueryInput | null>(null);
  const [jobs, setJobs] = useState<ShortlistJob[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load(q: ShortlistQueryInput, cursor: string | null) {
    setLoading(true);
    setProblem(null);
    try {
      const page = await getShortlist(cursor ? { ...q, cursor } : q);
      setJobs((before) => (cursor ? [...before, ...page.jobs] : page.jobs));
      setNextCursor(page.nextCursor);
      setDays(page.postedWithinDays);
    } catch (error) {
      if (!cursor) setJobs([]);
      setProblem(describeError(error));
    } finally {
      setLoading(false);
    }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const q = toQuery(form);
    setQuery(q);
    void load(q, null);
  }

  return (
    <section aria-label="Shortlist">
      <h2>Shortlist</h2>
      <form onSubmit={search} aria-label="Filters">
        <FilterFields form={form} set={(patch) => setForm((f) => ({ ...f, ...patch }))} />
        <button type="submit" disabled={loading}>
          Search
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      {query && days !== null && !problem && (
        <p role="status" aria-label="Shortlist results">
          {jobs.length} jobs listed in the last {days} days{nextCursor ? ' so far' : ''}
        </p>
      )}
      <ol aria-label="Jobs">
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} />
        ))}
      </ol>
      {query && nextCursor && (
        <button type="button" disabled={loading} onClick={() => void load(query, nextCursor)}>
          More jobs
        </button>
      )}
    </section>
  );
}

/**
 * Your shortlist when signed in: your saved filters (change them and save), and the jobs that fit
 * them, never one you marked "not for me".
 */
export function MyShortlist({
  saved,
  onSaved,
}: {
  saved: SavedFiltersResponse;
  onSaved: (saved: SavedFiltersResponse) => void;
}) {
  const [form, setForm] = useState<ShortlistForm>(() => fromSaved(saved));
  const [jobs, setJobs] = useState<ShortlistJob[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [retired, setRetired] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  // The first page loads as the screen opens.
  const [loading, setLoading] = useState(true);
  const [hidden, setHidden] = useState<ShortlistJob | null>(null);

  const show = useCallback((page: MyShortlistResponse, cursor: string | null) => {
    setJobs((before) => (cursor ? [...before, ...page.jobs] : page.jobs));
    setNextCursor(page.nextCursor);
    setDays(page.postedWithinDays);
    setRetired(page.retiredSkills);
  }, []);

  useEffect(() => {
    let live = true;
    getMyShortlist().then(
      (page) => {
        if (!live) return;
        show(page, null);
        setLoading(false);
      },
      (error: unknown) => {
        if (!live) return;
        setProblem(describeError(error));
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
  }, [show]);

  async function load(cursor: string | null) {
    setLoading(true);
    setProblem(null);
    try {
      show(await getMyShortlist(cursor ?? undefined), cursor);
    } catch (error) {
      if (!cursor) setJobs([]);
      setProblem(describeError(error));
    } finally {
      setLoading(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setProblem(null);
    try {
      onSaved(await saveFilters(toSaved(form)));
      setHidden(null);
      await load(null);
    } catch (error) {
      setProblem(describeError(error));
    }
  }

  async function hide(job: ShortlistJob, reason: HideReason, note: string) {
    try {
      await hideJob(job.id, { reason, note });
      setJobs((before) => before.filter((j) => j.id !== job.id));
      setHidden(job);
    } catch (error) {
      setProblem(describeError(error));
    }
  }

  async function undo(job: ShortlistJob) {
    try {
      await unhideJob(job.id);
      setHidden(null);
      await load(null);
    } catch (error) {
      setProblem(describeError(error));
    }
  }

  return (
    <section aria-label="Shortlist">
      <h2>Your shortlist</h2>
      <form onSubmit={save} aria-label="Filters">
        <FilterFields form={form} set={(patch) => setForm((f) => ({ ...f, ...patch }))} />
        <button type="submit" disabled={loading}>
          Save filters
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      {retired.length > 0 && (
        <p>Skills no longer in the skill list, left out of the order: {retired.join(', ')}</p>
      )}
      {hidden && (
        <p role="status" aria-label="Hidden">
          Hidden: {hidden.title}.{' '}
          <button type="button" onClick={() => void undo(hidden)}>
            Undo
          </button>
        </p>
      )}
      {days !== null && !problem && (
        <p role="status" aria-label="Shortlist results">
          {jobs.length} jobs listed in the last {days} days{nextCursor ? ' so far' : ''}
        </p>
      )}
      <ol aria-label="Jobs">
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} onHide={hide} />
        ))}
      </ol>
      {nextCursor && (
        <button type="button" disabled={loading} onClick={() => void load(nextCursor)}>
          More jobs
        </button>
      )}
    </section>
  );
}
