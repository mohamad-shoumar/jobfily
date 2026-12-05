import {
  DEFAULT_POSTED_WITHIN_DAYS,
  HIDE_REASONS,
  type HideReason,
  type MyShortlistResponse,
  type SavedFiltersResponse,
  type ShortlistJob,
} from '@jobfily/shared';
import { type FormEvent, useEffect, useId, useRef, useState } from 'react';
import { getMyShortlist, hideJob, saveFilters, unhideJob } from '../me/api';
import { Link } from '../navigation';
import { PATHS } from '../routes';
import { useEndOn401 } from '../session';
import { Loading, Problem } from '../ui/states';
import { getShortlist } from './api';
import { FilterFields } from './FilterFields';
import { FiltersToggle } from './FiltersToggle';
import {
  EMPTY_FORM,
  fromSaved,
  HIDE_REASON_NAMES,
  type ShortlistForm,
  type ShortlistQueryInput,
  toQuery,
  toSaved,
} from './form';
import {
  type AppliedFilters,
  levelLine,
  loosenHints,
  notStatedLine,
  placeLine,
  reasonLine,
} from './format';

type Hide = (job: ShortlistJob, reason: HideReason, note: string) => Promise<void>;

/** "Not for me": a reason from the list and an optional note, then Hide. */
function NotForMe({ job, onHide }: { job: ShortlistJob; onHide: Hide }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<HideReason | ''>('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  if (!open)
    return (
      <div className="job-actions">
        <button type="button" className="quiet" onClick={() => setOpen(true)}>
          Not for me
        </button>
      </div>
    );
  return (
    <form
      aria-label="Not for me"
      className="not-for-me"
      onSubmit={(e) => {
        e.preventDefault();
        if (reason === '') return;
        setBusy(true);
        void onHide(job, reason, note).finally(() => setBusy(false));
      }}
    >
      <label className="field">
        <span className="field-label">Why</span>
        <select value={reason} onChange={(e) => setReason(e.target.value as HideReason | '')}>
          <option value="">Pick a reason</option>
          {HIDE_REASONS.map((r) => (
            <option key={r} value={r}>
              {HIDE_REASON_NAMES[r]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span className="field-label">Note (optional)</span>
        <input value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="actions">
        <button type="submit" className="primary" disabled={reason === '' || busy} aria-busy={busy}>
          Hide
        </button>
        <button type="button" onClick={() => setOpen(false)}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** One job: what and where, why it is on the list in the posting's own words, and the link. */
function JobCard({ job, onHide }: { job: ShortlistJob; onHide?: Hide }) {
  const place = placeLine(job.countries, job.arrangement);
  const level = levelLine(job.level, job.yearsMin);
  const notStated = notStatedLine(job.notStated);
  return (
    <li>
      <article aria-label={job.title} className="job">
        <h3 className="job-title">
          {job.url ? (
            <a href={job.url} target="_blank" rel="noreferrer noopener">
              {job.title}
            </a>
          ) : (
            job.title
          )}
        </h3>
        <p className="job-meta">
          <span className="job-company">{job.company}</span>
          {place && <span>{place}</span>}
          {level && <span>{level}</span>}
        </p>
        <ul aria-label="Reasons" className="reasons">
          {job.reasons.map((reason) => {
            const { text, quote } = reasonLine(reason);
            return (
              <li key={reason.filter}>
                <span className="reason-text">{text}</span>
                {quote && (
                  <>
                    {' '}
                    <q className="quote">{quote}</q>
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {job.matchedSkills.length > 0 && (
          <p aria-label="Your skills it names" className="skills">
            <span className="skills-label">Your skills:</span>{' '}
            {job.matchedSkills.map((s) => (
              <span key={s.name} className="chip">
                {s.name}
              </span>
            ))}
          </p>
        )}
        {notStated && (
          <p aria-label="Not stated" className="small muted">
            {notStated}
          </p>
        )}
        {onHide && <NotForMe job={job} onHide={onHide} />}
      </article>
    </li>
  );
}

/** Nothing matched: say so, and which filters to loosen. */
function NoJobs({ filters }: { filters: AppliedFilters }) {
  return (
    <section aria-label="No jobs match" className="state state-empty">
      <h2>No jobs match these filters</h2>
      <p>
        A job missing a detail is never dropped, so it is these filters that narrow the list. Try:
      </p>
      <ul>
        {loosenHints(filters).map((hint) => (
          <li key={hint}>{hint}</li>
        ))}
      </ul>
    </section>
  );
}

/** The list part of a shortlist page: the count, the jobs, More, or why there are none. */
function Results({
  jobs,
  days,
  more,
  loading,
  problem,
  applied,
  onMore,
  onRetry,
  onHide,
}: {
  jobs: ShortlistJob[];
  days: number | null;
  more: boolean;
  loading: boolean;
  problem: unknown;
  applied: AppliedFilters | null;
  onMore: () => void;
  onRetry: () => void;
  onHide?: Hide;
}) {
  return (
    <div className="results" aria-busy={loading}>
      {problem !== null && <Problem error={problem} onRetry={onRetry} />}
      {days !== null && problem === null && jobs.length > 0 && (
        <p role="status" aria-label="Shortlist results" className="results-count">
          {jobs.length} jobs listed in the last {days} days{more ? ' so far' : ''}
        </p>
      )}
      {days !== null && problem === null && jobs.length === 0 && applied && !loading && (
        <NoJobs filters={applied} />
      )}
      <ol aria-label="Jobs" className="job-list">
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} onHide={onHide} />
        ))}
      </ol>
      {loading && <Loading>Loading jobs…</Loading>}
      {more && problem === null && (
        <button type="button" className="more" disabled={loading} onClick={onMore}>
          More jobs
        </button>
      )}
    </div>
  );
}

const appliedOf = (q: ShortlistQueryInput, days: number): AppliedFilters => ({
  roles: q.roles,
  levels: q.levels ?? [],
  countries: q.countries ?? [],
  remote: q.remote ?? false,
  arrangements: q.arrangements ?? [],
  postedWithinDays: q.postedWithinDays ?? days,
});

/**
 * Whether the filters are open below the layout's breakpoint, and folding them with the keyboard's
 * focus moved to the Filters button (the form it was in disappears). On wide screens the button is
 * hidden, so focusing it does nothing.
 */
function useFolding(startOpen: boolean) {
  const [open, setOpen] = useState(startOpen);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  function fold() {
    setOpen(false);
    button.current?.focus();
  }
  return { open, id, buttonRef: button, fold, toggle: () => setOpen((o) => !o) };
}

/** The public shortlist: filters, then the ranked jobs, each with the reasons it is there (ADR 005). */
export function Shortlist() {
  const [form, setForm] = useState<ShortlistForm>(EMPTY_FORM);
  const [query, setQuery] = useState<ShortlistQueryInput | null>(null);
  const [jobs, setJobs] = useState<ShortlistJob[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [failedCursor, setFailedCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  // On a phone the filters fold behind a button; nothing is searched yet, so they start open.
  const {
    open: filtersOpen,
    id: filtersId,
    buttonRef: filtersButton,
    fold: foldFilters,
    toggle: toggleFilters,
  } = useFolding(true);

  async function load(q: ShortlistQueryInput, cursor: string | null) {
    setLoading(true);
    setProblem(null);
    if (!cursor) {
      setJobs([]);
      setDays(null);
    }
    try {
      const page = await getShortlist(cursor ? { ...q, cursor } : q);
      setJobs((before) => (cursor ? [...before, ...page.jobs] : page.jobs));
      setNextCursor(page.nextCursor);
      setDays(page.postedWithinDays);
      // A search the api answered: the jobs come first. A refused one keeps the filters open.
      if (!cursor) foldFilters();
    } catch (error) {
      setProblem(error);
      setFailedCursor(cursor);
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
    <div className="stack">
      <header className="page-head">
        <h1>Shortlist</h1>
        <p className="muted">
          Open developer jobs from company job boards, each with the reasons it fits, quoted from
          the posting. <Link to={PATHS.sign_in}>Sign in</Link> to save your filters and hide jobs
          that are not for you.
        </p>
      </header>
      <section aria-label="Shortlist" className="shortlist-layout">
        <FiltersToggle
          ref={filtersButton}
          form={form}
          open={filtersOpen}
          controls={filtersId}
          onToggle={toggleFilters}
        />
        <form
          id={filtersId}
          onSubmit={search}
          aria-label="Filters"
          className={filtersOpen ? 'filters card' : 'filters filters-folded card'}
        >
          <FilterFields form={form} set={(patch) => setForm((f) => ({ ...f, ...patch }))} />
          <button type="submit" className="primary" disabled={loading} aria-busy={loading}>
            Search
          </button>
        </form>
        {query === null && problem === null ? (
          <p className="state muted">Pick at least one role, then Search.</p>
        ) : (
          <Results
            jobs={jobs}
            days={days}
            more={query !== null && nextCursor !== null}
            loading={loading}
            problem={problem}
            applied={query && appliedOf(query, days ?? DEFAULT_POSTED_WITHIN_DAYS)}
            onMore={() => query && void load(query, nextCursor)}
            onRetry={() => query && void load(query, failedCursor)}
          />
        )}
      </section>
    </div>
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
  const endOn401 = useEndOn401();
  const [form, setForm] = useState<ShortlistForm>(() => fromSaved(saved));
  const [jobs, setJobs] = useState<ShortlistJob[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [page, setPage] = useState<MyShortlistResponse | null>(null);
  const [problem, setProblem] = useState<unknown>(null);
  const [failedCursor, setFailedCursor] = useState<string | null>(null);
  // The first page loads as the screen opens.
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [hidden, setHidden] = useState<ShortlistJob | null>(null);
  // On a phone the saved filters fold behind a button, so the jobs come first.
  const {
    open: filtersOpen,
    id: filtersId,
    buttonRef: filtersButton,
    fold: foldFilters,
    toggle: toggleFilters,
  } = useFolding(false);

  function show(next: MyShortlistResponse, cursor: string | null) {
    setJobs((before) => (cursor ? [...before, ...next.jobs] : next.jobs));
    setNextCursor(next.nextCursor);
    setPage(next);
  }

  function failed(error: unknown) {
    endOn401(error);
    setProblem(error);
  }

  useEffect(() => {
    let live = true;
    getMyShortlist().then(
      (first) => {
        if (!live) return;
        setJobs(first.jobs);
        setNextCursor(first.nextCursor);
        setPage(first);
        setLoading(false);
      },
      (error: unknown) => {
        if (!live) return;
        failed(error);
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
    // Runs once, as the screen opens; `failed` only reads the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function load(cursor: string | null) {
    setLoading(true);
    setProblem(null);
    if (!cursor) setJobs([]);
    try {
      show(await getMyShortlist(cursor ?? undefined), cursor);
    } catch (error) {
      failed(error);
      setFailedCursor(cursor);
    } finally {
      setLoading(false);
    }
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setProblem(null);
    setSaving(true);
    try {
      onSaved(await saveFilters(toSaved(form)));
      setHidden(null);
      foldFilters();
      await load(null);
    } catch (error) {
      failed(error);
    } finally {
      setSaving(false);
    }
  }

  async function hide(job: ShortlistJob, reason: HideReason, note: string) {
    try {
      await hideJob(job.id, { reason, note });
      setJobs((before) => before.filter((j) => j.id !== job.id));
      setHidden(job);
    } catch (error) {
      failed(error);
    }
  }

  async function undo(job: ShortlistJob) {
    try {
      await unhideJob(job.id);
      setHidden(null);
      await load(null);
    } catch (error) {
      failed(error);
    }
  }

  return (
    <div className="stack">
      <header className="page-head page-head-row">
        <div>
          <h1>Your shortlist</h1>
          <p className="muted">Jobs that fit your saved filters, best match first.</p>
        </div>
        <Link to={PATHS.hidden} className="button">
          Jobs you hid
        </Link>
      </header>
      <section aria-label="Shortlist" className="shortlist-layout">
        <FiltersToggle
          ref={filtersButton}
          form={form}
          open={filtersOpen}
          controls={filtersId}
          onToggle={toggleFilters}
        />
        <form
          id={filtersId}
          onSubmit={save}
          aria-label="Filters"
          className={filtersOpen ? 'filters card' : 'filters filters-folded card'}
        >
          <FilterFields form={form} set={(patch) => setForm((f) => ({ ...f, ...patch }))} />
          <button type="submit" className="primary" disabled={loading || saving} aria-busy={saving}>
            Save filters
          </button>
        </form>
        <div className="stack">
          {page && page.retiredSkills.length > 0 && (
            <p className="notice">
              Skills no longer in the skill list, left out of the order:{' '}
              {page.retiredSkills.join(', ')}
            </p>
          )}
          {hidden && (
            <p role="status" aria-label="Hidden" className="notice">
              <span className="break">Hidden: {hidden.title}.</span>{' '}
              <button type="button" className="quiet" onClick={() => void undo(hidden)}>
                Undo
              </button>
            </p>
          )}
          <Results
            jobs={jobs}
            days={page?.postedWithinDays ?? null}
            more={nextCursor !== null}
            loading={loading}
            problem={problem}
            applied={page && page.filters}
            onMore={() => void load(nextCursor)}
            onRetry={() => void load(failedCursor)}
            onHide={hide}
          />
        </div>
      </section>
    </div>
  );
}
