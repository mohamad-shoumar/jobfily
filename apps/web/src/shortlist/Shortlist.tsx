import {
  DEFAULT_POSTED_WITHIN_DAYS,
  type Application,
  type MoveApplication,
  type MyShortlistJob,
  type MyShortlistResponse,
  type SavedFiltersResponse,
  type ShortlistJob,
} from '@jobfily/shared';
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useFills } from '../autofill/AutofillProvider';
import { getMyShortlist, hideJob, saveFilters } from '../me/api';
import { isFailure } from '../http';
import { messageFor } from '../messages';
import { useEndOn401 } from '../session';
import { moveApplication, saveJob, unsaveJob } from '../tracker/api';
import { STAGE_NAMES } from '../tracker/board';
import { focusIfLost } from '../ui/focus';
import { Modal } from '../ui/Modal';
import { Loading, Problem } from '../ui/states';
import { getShortlist } from './api';
import { FiltersButton, FiltersCard, FiltersDrawer, FiltersPanel } from './Filters';
import {
  EMPTY_FORM,
  fromSaved,
  type ShortlistForm,
  type ShortlistQueryInput,
  toQuery,
  toSaved,
} from './form';
import { type AppliedFilters, loosenHints, searchSentence } from './format';
import { JobDrawer, JobRow } from './Job';
import { Rail } from './Rail';

/** Nothing matched: say so, and which filters to loosen. */
function NoJobs({ filters }: { filters: AppliedFilters }) {
  return (
    <section aria-label="No jobs match" className="state-empty">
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

/** Where a job stands on the tracker; empty when it has no card there. */
type Standing = Pick<MyShortlistJob, 'stage' | 'keptAnswers'>;

/** "Not for me" that did not work: the job is still on the list. */
interface HideProblem {
  job: ShortlistJob;
  error: unknown;
}

/** What a signed-in list can do with a job; the public one can do neither. */
interface RowActions {
  onHide?: (job: ShortlistJob) => void;
  hideProblem?: HideProblem | null;
  /** Saving to the tracker, and why the last try did not go through. */
  saving?: {
    toggle: (job: MyShortlistJob) => void;
    move: (job: MyShortlistJob, to: MoveApplication) => void;
    problem: { jobId: string; text: string } | null;
  };
}

const FADE_MS = 160;
const reducedMotion = () =>
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The jobs, and the drawer that shows one of them. Next job moves along the list. Setting a job
 * aside takes it off the list at once and puts the keyboard on the job that took its place; from
 * the drawer, the next job opens instead.
 */
function JobList({
  jobs,
  firstNew,
  onHide,
  hideProblem,
  saving,
}: {
  jobs: MyShortlistJob[];
  /** The first job More jobs added: the keyboard goes there from the button. */
  firstNew?: string;
} & RowActions) {
  const [openId, setOpenId] = useState<string | null>(null);
  // An object, so asking for the same job twice moves the focus twice.
  const [focus, setFocus] = useState<{ id: string } | null>(null);
  // The last job set aside from the drawer: the drawer says when that did not work.
  const [drawerHid, setDrawerHid] = useState<string | null>(null);
  const [leaving, setLeaving] = useState<ReadonlySet<string>>(new Set());
  const titles = useRef(new Map<string, HTMLButtonElement>());
  const index = openId === null ? -1 : jobs.findIndex((j) => j.id === openId);
  const job = index >= 0 ? jobs[index]! : null;
  const next = index >= 0 ? jobs[index + 1] : undefined;
  const saveProps = (j: MyShortlistJob) => ({
    onSave: saving && (() => saving.toggle(j)),
    saveProblem: saving?.problem?.jobId === j.id ? saving.problem.text : null,
  });

  useEffect(() => {
    if (focus !== null) titles.current.get(focus.id)?.focus();
  }, [focus]);
  useEffect(() => {
    if (firstNew !== undefined) focusIfLost(titles.current.get(firstNew));
  }, [firstNew]);

  /** Closes the drawer with the keyboard on a job: the one it showed, or the one in its place. */
  const closeOn = (id: string | undefined) => {
    setOpenId(null);
    if (id !== undefined) setFocus({ id });
  };
  const problemOf = (id: string) =>
    hideProblem?.job.id === id ? messageFor(hideProblem.error) : undefined;

  /** The job that takes this one's place: the one after it, else the one before. */
  const neighbour = (id: string) => {
    const at = jobs.findIndex((j) => j.id === id);
    return jobs[at + 1] ?? jobs[at - 1] ?? null;
  };

  return (
    <>
      <ol aria-label="Jobs" className="job-list">
        {jobs.map((j) => (
          <JobRow
            key={j.id}
            job={j}
            openRef={(el) => {
              if (el) titles.current.set(j.id, el);
              else titles.current.delete(j.id);
            }}
            onOpen={() => {
              setDrawerHid(null);
              setOpenId(j.id);
            }}
            leaving={leaving.has(j.id)}
            {...saveProps(j)}
            onMove={
              saving &&
              ((to) => {
                saving.move(j, to);
                // Its Autofill buttons go as it moves on.
                setFocus({ id: j.id });
              })
            }
            problem={problemOf(j.id)}
            onHide={
              onHide &&
              (() => {
                if (leaving.has(j.id)) return;
                const to = neighbour(j.id);
                if (to) setFocus({ id: to.id });
                setLeaving((s) => new Set(s).add(j.id));
                // A short fade, then it leaves the list (at once when motion is reduced).
                window.setTimeout(
                  () => {
                    setLeaving((s) => {
                      const next = new Set(s);
                      next.delete(j.id);
                      return next;
                    });
                    onHide(j);
                  },
                  reducedMotion() ? 0 : FADE_MS,
                );
              })
            }
          />
        ))}
      </ol>
      <JobDrawer
        job={job}
        problem={
          hideProblem && hideProblem.job.id === drawerHid
            ? { title: hideProblem.job.title, why: messageFor(hideProblem.error) }
            : undefined
        }
        onClose={() => closeOn(job?.id)}
        onNext={next && (() => setOpenId(next.id))}
        {...(job && saveProps(job))}
        onMove={saving && job ? (to) => saving.move(job, to) : undefined}
        onHide={
          onHide && job
            ? () => {
                if (next) setOpenId(next.id);
                else closeOn(neighbour(job.id)?.id);
                setDrawerHid(job.id);
                onHide(job);
              }
            : undefined
        }
      />
    </>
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
  ...list
}: {
  jobs: MyShortlistJob[];
  days: number | null;
  more: boolean;
  loading: boolean;
  problem: unknown;
  applied: AppliedFilters | null;
  onMore: () => void;
  onRetry: () => void;
} & Omit<ComponentProps<typeof JobList>, 'jobs'>) {
  return (
    <div className="results" aria-busy={loading}>
      {days !== null && problem === null && jobs.length > 0 && (
        <p role="status" aria-label="Shortlist results" className="results-count">
          <strong>{jobs.length} jobs</strong> listed in the last {days} days
          {more ? ' so far' : ''}, best match first
        </p>
      )}
      {days !== null &&
        problem === null &&
        jobs.length === 0 &&
        applied &&
        !loading &&
        (more ? (
          <p role="status">You set aside every job shown so far. There are more.</p>
        ) : (
          <NoJobs filters={applied} />
        ))}
      <JobList jobs={jobs} {...list} />
      {loading && <Loading>Loading jobs…</Loading>}
      {problem !== null && <Problem error={problem} onRetry={onRetry} />}
      {more && problem === null && (
        <button type="button" className="more" disabled={loading} onClick={onMore}>
          More jobs
        </button>
      )}
    </div>
  );
}

/** The search in one sentence, with the button that opens the filters. */
function SearchLine({ sentence, children }: { sentence: string; children: ReactNode }) {
  return (
    <div className="search-line">
      <p aria-label="Your search">{sentence}</p>
      {children}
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
  skills: q.skills ?? [],
});

/**
 * The filters drawer's state, and the keyboard's focus back on the Filters button once the drawer
 * closes after a search or save (or, on the public page, once the first search shows the list).
 */
function useFiltersDrawer() {
  const [open, setOpen] = useState(false);
  const [refocus, setRefocus] = useState(0);
  const buttonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (refocus > 0) buttonRef.current?.focus();
  }, [refocus]);
  return {
    open,
    buttonRef,
    show: () => setOpen(true),
    hide: () => setOpen(false),
    done: () => {
      setOpen(false);
      setRefocus((n) => n + 1);
    },
  };
}

/**
 * The public shortlist (ADR 005): first the filters on the page; once a search answers, the jobs,
 * and the filters behind a button.
 */
export function Shortlist() {
  const [form, setForm] = useState<ShortlistForm>(EMPTY_FORM);
  const [query, setQuery] = useState<ShortlistQueryInput | null>(null);
  // The form as last searched: what the drawer goes back to when it is closed without searching.
  const [searched, setSearched] = useState<ShortlistForm>(EMPTY_FORM);
  const [jobs, setJobs] = useState<ShortlistJob[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [formProblem, setFormProblem] = useState<unknown>(null);
  const [listProblem, setListProblem] = useState<unknown>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [firstNew, setFirstNew] = useState<string>();
  // Counts the lists asked for: a page that answers after another search is not added to its list.
  const asked = useRef(0);
  const { open, buttonRef, show, hide: closeFilters, done } = useFiltersDrawer();
  const set = (patch: Partial<ShortlistForm>) => setForm((f) => ({ ...f, ...patch }));

  async function search(event?: FormEvent) {
    event?.preventDefault();
    if (searching) return;
    const q = toQuery(form);
    setSearching(true);
    setFormProblem(null);
    try {
      const page = await getShortlist(q);
      asked.current += 1;
      setLoadingMore(false);
      setQuery(q);
      setSearched(form);
      setJobs(page.jobs);
      setNextCursor(page.nextCursor);
      setDays(page.postedWithinDays);
      setListProblem(null);
      done();
    } catch (error) {
      // The filters stay open, with the reason, to fix and try again.
      setFormProblem(error);
    } finally {
      setSearching(false);
    }
  }

  async function more() {
    if (!query || !nextCursor) return;
    const mine = asked.current;
    setLoadingMore(true);
    setListProblem(null);
    try {
      const page = await getShortlist({ ...query, cursor: nextCursor });
      if (mine !== asked.current) return;
      setJobs((before) => [...before, ...page.jobs]);
      setFirstNew(page.jobs[0]?.id);
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (mine === asked.current) setListProblem(error);
    } finally {
      if (mine === asked.current) setLoadingMore(false);
    }
  }

  const formProps = {
    form,
    set,
    onSubmit: (e: FormEvent) => void search(e),
    submitLabel: 'Search',
    busy: searching,
    problem: formProblem,
    onRetry: () => void search(),
  };

  return (
    <div className="stack">
      <h1 className="visually-hidden">Shortlist</h1>
      <div className="shortlist">
        <section aria-label="Shortlist" className="shortlist-main">
          {query === null ? (
            <div className="start">
              <div className="page-head">
                <h2>What are you looking for?</h2>
                <p className="muted">
                  Open developer jobs from company job boards, newest and best match first. Pick a
                  role at least.
                </p>
              </div>
              <FiltersCard {...formProps} />
            </div>
          ) : (
            <>
              <SearchLine
                sentence={searchSentence(appliedOf(query, days ?? DEFAULT_POSTED_WITHIN_DAYS))}
              >
                <FiltersButton ref={buttonRef} form={form} open={open} onOpen={show} />
              </SearchLine>
              <Results
                jobs={jobs}
                days={days}
                more={nextCursor !== null}
                loading={loadingMore}
                problem={listProblem}
                applied={appliedOf(query, days ?? DEFAULT_POSTED_WITHIN_DAYS)}
                firstNew={firstNew}
                onMore={() => void more()}
                onRetry={() => void more()}
              />
              <FiltersDrawer
                {...formProps}
                open={open}
                onClose={() => {
                  if (!searching) setForm(searched);
                  setFormProblem(null);
                  closeFilters();
                }}
              />
            </>
          )}
        </section>
        <Rail signedIn={false} filters={query !== null && <FiltersPanel {...formProps} />} />
      </div>
    </div>
  );
}

/**
 * Your shortlist when signed in: your saved filters in a sentence (change them in the drawer and
 * save), and the jobs that fit them, never one you set aside as "not for me".
 */
export function MyShortlist({
  saved,
  onSaved,
}: {
  saved: SavedFiltersResponse;
  onSaved: (saved: SavedFiltersResponse) => void;
}) {
  const endOn401 = useEndOn401();
  const fills = useFills();
  const [form, setForm] = useState<ShortlistForm>(() => fromSaved(saved));
  const [jobs, setJobs] = useState<MyShortlistJob[]>([]);
  const [saveProblem, setSaveProblem] = useState<{ jobId: string; text: string } | null>(null);
  /** The job the page asks about before it takes it, and the answers kept for it, off the tracker. */
  const [asking, setAsking] = useState<MyShortlistJob | null>(null);
  const lastToggle = useRef(new Map<string, object>());
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [page, setPage] = useState<MyShortlistResponse | null>(null);
  const [listProblem, setListProblem] = useState<unknown>(null);
  const [formProblem, setFormProblem] = useState<unknown>(null);
  const [hideProblem, setHideProblem] = useState<HideProblem | null>(null);
  const [failedCursor, setFailedCursor] = useState<string | null>(null);
  const [firstNew, setFirstNew] = useState<string>();
  // Counts the pages asked for: only the last one's answer is shown, so a slow page of the filters
  // before never lands in the list of the new ones.
  const asked = useRef(0);
  // The first page loads as the screen opens.
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const { open, buttonRef, show, hide: closeFilters, done } = useFiltersDrawer();

  // The tracker read again: the extension may have marked a job applied, or another tab moved it.
  const shown = useRef(jobs);
  useEffect(() => {
    shown.current = jobs;
  }, [jobs]);
  useEffect(
    () =>
      fills.onCards((cards) => {
        const now = new Map(cards.map((card) => [card.jobId, card]));
        const moved = shown.current.filter(
          (j) => j.stage === 'saved' && (now.get(j.id)?.stage ?? 'saved') !== 'saved',
        );
        if (moved.length > 0)
          fills.tell(
            moved.map((j) => `${j.title} is in ${STAGE_NAMES[now.get(j.id)!.stage]}.`).join(' '),
          );
        setJobs((before) =>
          before.map((j) => {
            const { stage, keptAnswers } = now.get(j.id) ?? {};
            return j.stage === stage && j.keptAnswers === keptAnswers
              ? j
              : { ...j, stage, keptAnswers };
          }),
        );
      }),
    [fills],
  );
  /** A saved job may have been filled before: its row says how that went. */
  const readFills = (listed: MyShortlistJob[]) => {
    if (listed.some((j) => j.stage === 'saved' && !fills.knows(j.id))) void fills.refresh();
  };

  async function load(cursor: string | null) {
    const mine = ++asked.current;
    setLoading(true);
    setListProblem(null);
    if (!cursor) {
      setJobs([]);
      setHideProblem(null);
    }
    try {
      const next = await getMyShortlist(cursor ?? undefined);
      if (mine !== asked.current) return;
      setJobs((before) => (cursor ? [...before, ...next.jobs] : next.jobs));
      if (cursor) setFirstNew(next.jobs[0]?.id);
      setNextCursor(next.nextCursor);
      setPage(next);
      readFills(next.jobs);
    } catch (error) {
      endOn401(error);
      if (mine !== asked.current) return;
      setListProblem(error);
      setFailedCursor(cursor);
    } finally {
      if (mine === asked.current) setLoading(false);
    }
  }

  useEffect(() => {
    let live = true;
    const mine = asked.current;
    getMyShortlist().then(
      (first) => {
        if (!live || mine !== asked.current) return;
        setJobs(first.jobs);
        setNextCursor(first.nextCursor);
        setPage(first);
        setLoading(false);
        readFills(first.jobs);
      },
      (error: unknown) => {
        if (!live) return;
        endOn401(error);
        if (mine !== asked.current) return;
        setListProblem(error);
        setLoading(false);
      },
    );
    return () => {
      live = false;
    };
    // Runs once, as the screen opens; the functions it calls only read the session and the fills.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(event?: FormEvent) {
    event?.preventDefault();
    if (saving) return;
    setFormProblem(null);
    setSaving(true);
    try {
      onSaved(await saveFilters(toSaved(form)));
      done();
      await load(null);
    } catch (error) {
      endOn401(error);
      setFormProblem(error);
    } finally {
      setSaving(false);
    }
  }

  /**
   * "Not for me": the job leaves the list at once. If that fails, it comes back where it was, with
   * the reason on it; a job no longer in the catalog (404) stays away.
   */
  function hide(job: ShortlistJob) {
    const at = jobs.findIndex((j) => j.id === job.id);
    setHideProblem(null);
    setJobs((before) => before.filter((j) => j.id !== job.id));
    hideJob(job.id).catch((error: unknown) => {
      if (isFailure(error, 'not_found')) return;
      endOn401(error);
      setHideProblem({ job, error });
      setJobs((before) =>
        before.some((j) => j.id === job.id)
          ? before
          : [...before.slice(0, at), job, ...before.slice(at)],
      );
    });
  }

  /**
   * A change of where a job stands on the tracker shows at once. If the api refuses, it goes back, and
   * its row says why. Only the last click's answer is shown, whatever came before it.
   */
  function change(job: MyShortlistJob, next: Standing, ask: () => Promise<Standing>) {
    const click = {};
    lastToggle.current.set(job.id, click);
    const isLast = () => lastToggle.current.get(job.id) === click;
    const show = ({ stage, keptAnswers }: Standing) => {
      if (isLast())
        setJobs((before) =>
          before.map((j) => (j.id === job.id ? { ...j, stage, keptAnswers } : j)),
        );
    };
    setSaveProblem(null);
    show(next);
    ask().then(show, (error: unknown) => {
      endOn401(error);
      show(job);
      if (isLast()) setSaveProblem({ jobId: job.id, text: messageFor(error) });
    });
  }
  const standingOf = (card: Application): Standing => {
    fills.learnCard(card);
    return card;
  };

  function takeBack(job: MyShortlistJob) {
    setAsking(null);
    change(job, {}, async () => {
      const stage = await unsaveJob(job.id);
      if (stage === undefined) {
        fills.forget(job.id);
        return {};
      }
      return { stage, keptAnswers: job.keptAnswers };
    });
  }

  /**
   * Save: the job goes on the tracker, or comes off it again while it is only saved. Answers kept for
   * it would go too, so then the page asks first.
   */
  function toggleSaved(job: MyShortlistJob) {
    if (job.stage === undefined)
      change(job, { stage: 'saved', keptAnswers: 0 }, () => saveJob(job.id).then(standingOf));
    else if (job.keptAnswers) setAsking(job);
    else takeBack(job);
  }
  const move = (job: MyShortlistJob, to: MoveApplication) =>
    change(job, { stage: to.stage, keptAnswers: job.keptAnswers }, () =>
      moveApplication(job.id, to).then(standingOf),
    );

  const formProps = {
    form,
    set: (patch: Partial<ShortlistForm>) => setForm((f) => ({ ...f, ...patch })),
    onSubmit: (e: FormEvent) => void save(e),
    submitLabel: 'Save filters',
    busy: saving,
    problem: formProblem,
    onRetry: () => void save(),
  };

  const filters: AppliedFilters = page
    ? page.filters
    : { ...saved, postedWithinDays: saved.postedWithinDays ?? DEFAULT_POSTED_WITHIN_DAYS };

  return (
    <div className="stack">
      <h1 className="visually-hidden">Your shortlist</h1>
      <div className="shortlist">
        <section aria-label="Shortlist" className="shortlist-main">
          <SearchLine sentence={searchSentence(filters)}>
            <FiltersButton ref={buttonRef} form={form} open={open} onOpen={show} />
          </SearchLine>
          {page && page.retiredSkills.length > 0 && (
            <p className="notice">
              Skills no longer in the skill list, left out of the order:{' '}
              {page.retiredSkills.join(', ')}
            </p>
          )}
          <Results
            jobs={jobs}
            days={page?.postedWithinDays ?? null}
            more={nextCursor !== null}
            loading={loading}
            problem={listProblem}
            applied={page && page.filters}
            firstNew={firstNew}
            hideProblem={hideProblem}
            onMore={() => void load(nextCursor)}
            onRetry={() => void load(failedCursor)}
            onHide={hide}
            saving={{ toggle: toggleSaved, move, problem: saveProblem }}
          />
          <FiltersDrawer
            {...formProps}
            open={open}
            onClose={() => {
              // Closed without saving: back to the filters in use.
              if (!saving) setForm(fromSaved(saved));
              setFormProblem(null);
              closeFilters();
            }}
          />
        </section>
        <Rail signedIn filters={<FiltersPanel {...formProps} />} />
      </div>
      <Modal
        open={asking !== null}
        onClose={() => setAsking(null)}
        title="Remove this job and the answers kept for it?"
      >
        <p>
          <span className="break">{asking?.title}</span> is only saved on your tracker. This cannot
          be undone.
        </p>
        <div className="actions">
          <button type="button" className="danger" onClick={() => asking && takeBack(asking)}>
            Yes, remove
          </button>
          <button type="button" data-autofocus onClick={() => setAsking(null)}>
            Keep
          </button>
        </div>
      </Modal>
    </div>
  );
}
