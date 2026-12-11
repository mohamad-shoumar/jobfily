import type { WorkHistoryResponse } from '@jobfily/shared';
import { type ReactNode, type SubmitEvent, useEffect, useRef, useState } from 'react';
import { ApiFailure, isFailure } from '../http';
import { useLeaveWarning } from '../navigation';
import { Loading, Problem } from '../ui/states';
import { useLoad } from '../ui/use-load';
import { useOnReturn } from '../ui/use-on-return';
import { getWorkHistory, saveWorkHistory } from './api';
import {
  emptyJob,
  emptySchool,
  type HistoryDraft,
  type JobDraft,
  moved,
  type Problems,
  problemsOf,
  sameHistory,
  type SchoolDraft,
  toDraft,
  toHistory,
} from './form';
import { JobEntry, SchoolEntry } from './HistoryEntry';

const MAX_JOBS = 30;
const MAX_SCHOOLS = 15;

interface Editing {
  /** The history as last saved, and when. */
  saved: HistoryDraft;
  updatedAt: string | null;
  draft: HistoryDraft;
  /** What someone else (your assistant, another tab) saved since, while this draft has changes. */
  theirs: WorkHistoryResponse | null;
}

function startFrom(response: WorkHistoryResponse): Editing {
  const draft = toDraft(response);
  return { saved: draft, updatedAt: response.updatedAt, draft, theirs: null };
}

const hasChanges = ({ saved, draft }: Editing) => !sameHistory(saved, draft);

/** What a newer answer of the api does: it takes over, unless there are changes to lose. */
function withLatest(editing: Editing, latest: WorkHistoryResponse): Editing {
  if (latest.updatedAt === (editing.theirs ?? editing).updatedAt) return editing;
  return hasChanges(editing) ? { ...editing, theirs: latest } : startFrom(latest);
}

function EntryList({ empty, children }: { empty: string; children: ReactNode[] }) {
  if (children.length === 0) return <p className="muted">{empty}</p>;
  return <ul className="plain-list history-list">{children}</ul>;
}

function Editor({ loaded }: { loaded: WorkHistoryResponse }) {
  const [editing, setEditing] = useState(() => startFrom(loaded));
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const [problems, setProblems] = useState<Problems>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  /** What gets the keyboard once the change is on the page: a CSS selector. */
  const [focus, setFocus] = useState<string | null>(null);
  const form = useRef<HTMLFormElement>(null);

  const { draft } = editing;
  const changed = hasChanges(editing);
  useLeaveWarning(changed);

  useEffect(() => {
    if (focus === null) return;
    form.current?.querySelector<HTMLElement>(focus)?.focus();
  }, [focus]);

  /** Counts the starts and ends of saves: a history asked for before one is not the latest. */
  const saves = useRef(0);
  const [readLatest] = useState(() => async () => {
    const before = saves.current;
    const latest = await getWorkHistory();
    if (saves.current === before) setEditing((now) => withLatest(now, latest));
  });
  // A failure here is nothing to show: the page still has what it had.
  const [checkLatest] = useState(() => () => void readLatest().catch(() => undefined));
  useOnReturn(checkLatest);

  function change(next: HistoryDraft) {
    setEditing((now) => ({ ...now, draft: next }));
    setDone(false);
    setFocus(null);
    // A field's message goes as soon as it is right; new ones wait for Save.
    if (Object.keys(problems).length > 0) {
      const still = problemsOf(next);
      setProblems(
        Object.fromEntries(
          Object.entries(problems).map(([id, fields]) => [
            id,
            Object.fromEntries(
              Object.keys(fields).flatMap((f) => (still[id]?.[f] ? [[f, still[id][f]]] : [])),
            ),
          ]),
        ),
      );
    }
  }

  const toggle = (id: string) =>
    setOpen((now) => {
      const next = new Set(now);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  function add(entry: { id: string }, next: HistoryDraft) {
    change(next);
    setOpen((now) => new Set(now).add(entry.id));
    setFocus(`[data-entry="${entry.id}"] input`);
  }

  /** The props every entry of a list shares; `put` places the changed list in the draft. */
  function entryProps<T extends { id: string }>(
    list: T[],
    index: number,
    kind: 'Job' | 'School',
    put: (list: T[]) => HistoryDraft,
  ) {
    const { id } = list[index]!;
    const last = list.length - 1;
    return {
      place: `${kind} ${index + 1}`,
      open: open.has(id),
      first: index === 0,
      last: index === last,
      problems: problems[id],
      onToggle: () => toggle(id),
      onMove: (by: -1 | 1) => {
        change(put(moved(list, index, by)));
        // Its button may now be off (the list's end): then the other one gets the keyboard.
        const to = index + by;
        const up = by === -1 ? to > 0 : to === last;
        setFocus(`#${id}-${up ? 'up' : 'down'}`);
      },
      onRemove: () => {
        change(put(list.filter((entry) => entry.id !== id)));
        setFocus(`[data-add="${kind}"]`);
      },
      onChange: (fields: Partial<T>) =>
        change(put(list.map((entry) => (entry.id === id ? { ...entry, ...fields } : entry)))),
    };
  }
  const putWork = (work: JobDraft[]) => ({ ...draft, work });
  const putEducation = (education: SchoolDraft[]) => ({ ...draft, education });

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    setFailed(null);
    setFocus(null);
    const found = problemsOf(draft);
    setProblems(found);
    if (Object.keys(found).length > 0) {
      setOpen((now) => new Set([...now, ...Object.keys(found)]));
      setFocus('[aria-invalid="true"]');
      return;
    }
    setBusy(true);
    saves.current += 1;
    try {
      // Based on theirs once the page has said so: saving then is choosing this one.
      const basedOn = (editing.theirs ?? editing).updatedAt;
      const saved = await saveWorkHistory({ ...toHistory(draft), basedOn });
      saves.current += 1;
      setEditing(startFrom(saved));
      setOpen(new Set());
      setDone(true);
    } catch (error) {
      const changed = error instanceof ApiFailure && error.code === 'changed';
      setFailed(
        changed
          ? await readLatest().then(
              () => null,
              (e: unknown) => e,
            )
          : error,
      );
    } finally {
      setBusy(false);
    }
  }

  function discard() {
    setEditing((now) => (now.theirs ? startFrom(now.theirs) : { ...now, draft: now.saved }));
    setProblems({});
    setFailed(null);
    setOpen(new Set());
  }

  const wrong = Object.values(problems).some((fields) => Object.keys(fields).length > 0);
  return (
    <form ref={form} className="stack" noValidate onSubmit={(e) => void save(e)}>
      <fieldset className="history" disabled={busy}>
        <div className="stack">
          <h3>Jobs</h3>
          <EntryList empty="No jobs yet. Put the latest first, as a form would show them.">
            {draft.work.map((job, i) => (
              <JobEntry key={job.id} job={job} {...entryProps(draft.work, i, 'Job', putWork)} />
            ))}
          </EntryList>
          <button
            type="button"
            className="more"
            data-add="Job"
            disabled={draft.work.length >= MAX_JOBS}
            onClick={() => {
              const job = emptyJob();
              add(job, putWork([...draft.work, job]));
            }}
          >
            Add a job
          </button>
        </div>
        <div className="stack">
          <h3>Schools</h3>
          <EntryList empty="No schools yet.">
            {draft.education.map((school, i) => (
              <SchoolEntry
                key={school.id}
                school={school}
                {...entryProps(draft.education, i, 'School', putEducation)}
              />
            ))}
          </EntryList>
          <button
            type="button"
            className="more"
            data-add="School"
            disabled={draft.education.length >= MAX_SCHOOLS}
            onClick={() => {
              const school = emptySchool();
              add(school, putEducation([...draft.education, school]));
            }}
          >
            Add a school
          </button>
        </div>
      </fieldset>
      {editing.theirs && (
        <p role="alert" className="notice notice-warning">
          Your work history was saved somewhere else since you started, by your assistant or in
          another tab. Saving here replaces it; discard your changes to see it.
        </p>
      )}
      {isFailure(failed, 'signed_out') ? (
        <p role="alert" className="notice notice-warning">
          You are signed out. Nothing you wrote is lost: sign in again in another tab, then save
          here.
        </p>
      ) : (
        failed !== null && <Problem error={failed} />
      )}
      <div className={changed ? 'save-bar waiting' : 'save-bar'}>
        <button type="submit" className="primary" disabled={busy || !changed} aria-busy={busy}>
          Save work history
        </button>
        {changed && (
          <button type="button" className="quiet" disabled={busy} onClick={discard}>
            Discard<span className="visually-hidden"> changes</span>
          </button>
        )}
        <p role="status" className="hint">
          {wrong
            ? 'Not saved: check the fields marked above.'
            : changed
              ? 'Unsaved changes'
              : done && 'Saved'}
        </p>
      </div>
    </form>
  );
}

/** Your jobs and schools, written here or filled in by your assistant, saved all at once. */
export function WorkHistoryEditor() {
  const { data, error, loading, reload } = useLoad(getWorkHistory);
  if (error) return <Problem error={error} onRetry={reload} />;
  if (loading || data === undefined) return <Loading>Loading your work history…</Loading>;
  return <Editor loaded={data} />;
}
