import { AnswerInput, type JobAnswer, questionKey, type SavedAnswer } from '@jobfily/shared';
import { type ReactNode, type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import { isFailure } from '../http';
import { useLeaveWarning } from '../navigation';
import { useEndOn401 } from '../session';
import { Loading, Problem } from '../ui/states';
import { useLoad } from '../ui/use-load';
import { useOnReturn } from '../ui/use-on-return';
import {
  deleteAnswer,
  deleteJobAnswer,
  getJobAnswers,
  getSavedAnswers,
  saveAnswer,
  saveJobAnswer,
} from './api';
import { FieldError } from './fields';

const MAX_ANSWER = 5000;

function answerProblem(answer: string): string | null {
  if (answer.trim() === '') return 'Enter an answer, or delete it instead.';
  if (!AnswerInput.shape.answer.safeParse(answer).success)
    return `At most ${MAX_ANSWER.toLocaleString('en')} characters. This has ${answer.trim().length.toLocaleString('en')}.`;
  return null;
}

/** One answer being changed. `saved` may change meanwhile: what is typed stays. */
function EditAnswer({
  saved,
  save: keep,
  onSaved,
  onCancel,
}: {
  saved: SavedAnswer;
  save: (answer: AnswerInput) => Promise<SavedAnswer>;
  onSaved: (answer: SavedAnswer) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const box = useRef<HTMLTextAreaElement>(null);
  /** What was typed, and over which answer; null while nothing was. */
  const [typed, setTyped] = useState<{ text: string; over: string } | null>(null);
  const answer = typed?.text ?? saved.answer;
  const changed = answer !== saved.answer;
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  useLeaveWarning(changed);
  useEffect(() => box.current?.focus(), []);

  async function save(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const found = answerProblem(answer);
    setProblem(found);
    setFailed(null);
    if (found) {
      box.current?.focus();
      return;
    }
    setBusy(true);
    try {
      onSaved(await keep({ question: saved.question, answer }));
    } catch (error) {
      setFailed(error);
      setBusy(false);
    }
  }

  return (
    <form className="field" noValidate onSubmit={(e) => void save(e)}>
      <label htmlFor={id} className="field-label">
        {saved.question}
      </label>
      <textarea
        ref={box}
        id={id}
        rows={Math.min(8, Math.max(2, Math.ceil(answer.length / 60)))}
        value={answer}
        aria-invalid={problem ? true : undefined}
        aria-describedby={problem ? `${id}-error` : undefined}
        onChange={(e) => {
          const text = e.target.value;
          setTyped((before) => ({ text, over: before?.over ?? saved.answer }));
          if (problem) setProblem(answerProblem(text));
        }}
      />
      {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
      {changed && typed !== null && typed.over !== saved.answer && (
        <p role="alert" className="notice notice-warning">
          This answer was saved somewhere else since you started. Saving here replaces it; cancel to
          see it.
        </p>
      )}
      {failed !== null && <Problem error={failed} />}
      <div className="actions">
        <button type="submit" className="primary" disabled={busy} aria-busy={busy}>
          Save
        </button>
        <button type="button" disabled={busy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/** The list with an answer put in: in place of the one to its question, else where `at` says. */
const withAnswer = (list: SavedAnswer[], answer: SavedAnswer, at = list.length) =>
  list.some((a) => a.question === answer.question)
    ? list.map((a) => (a.question === answer.question ? answer : a))
    : list.toSpliced(at, 0, answer);

/** Re-reads when an answer moved between all jobs and one: the other list changed too. */
function useOnMoved(moved: number, readAgain: () => Promise<void>) {
  const seen = useRef(moved);
  useEffect(() => {
    if (seen.current === moved) return;
    seen.current = moved;
    void readAgain();
  }, [moved, readAgain]);
}

/**
 * The answers Joblify keeps: for every job's form, and for one job's only. New ones come from the
 * forms you fill in, so there is no Add here.
 */
export function SavedAnswers() {
  const [moved, setMoved] = useState(0);
  const onMoved = () => setMoved((n) => n + 1);
  return (
    <>
      <ForAllJobs moved={moved} onMoved={onMoved} />
      <ForOneJob moved={moved} onMoved={onMoved} />
    </>
  );
}

/**
 * The answers the extension may fill into every job's form: change one, delete it with Undo, or keep
 * it for the job it came from only.
 */
function ForAllJobs({ moved, onMoved }: { moved: number; onMoved: () => void }) {
  const heading = useId();
  const endOn401 = useEndOn401();
  const { data: answers, error, loading, reload, update } = useLoad(getSavedAnswers);
  /** The questions of the answers being changed. */
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  /** The answer deleted last, and where it was on the list. */
  const [deleted, setDeleted] = useState<{ answer: SavedAnswer; at: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const undo = useRef<HTMLButtonElement>(null);
  const editButtons = useRef(new Map<string, HTMLButtonElement>());
  /** The question whose Edit button gets the keyboard back. */
  const [returnTo, setReturnTo] = useState<string | null>(null);

  useEffect(() => {
    if (deleted) undo.current?.focus();
  }, [deleted]);
  useEffect(() => {
    if (returnTo !== null) editButtons.current.get(returnTo)?.focus();
  }, [returnTo]);

  // A form may have saved some meanwhile: the list is read again when the user comes back, unless a
  // change made here crossed it. An answer being changed stays, gone or not.
  const changes = useRef(0);
  const open = useRef(editing);
  useEffect(() => {
    open.current = editing;
  }, [editing]);
  const [readAgain] = useState(() => async () => {
    const before = changes.current;
    // A failure here is nothing to show: the page still has what it had.
    const latest = await getSavedAnswers().catch(() => null);
    if (latest === null || changes.current !== before) return;
    update((now) =>
      now.reduce(
        (list, a, at) =>
          open.current.has(a.question) && !latest.some((l) => l.question === a.question)
            ? withAnswer(list, a, at)
            : list,
        latest,
      ),
    );
  });
  useOnReturn(readAgain);
  useOnMoved(moved, readAgain);

  if (error) return <Problem error={error} onRetry={reload} />;
  if (loading || answers === undefined) return <Loading>Loading your saved answers…</Loading>;

  function stopEditing(question: string) {
    setEditing((now) => new Set([...now].filter((q) => q !== question)));
    setReturnTo(question);
  }

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setFailed(null);
    setReturnTo(null);
    changes.current += 1;
    try {
      await action();
      changes.current += 1;
    } catch (e) {
      endOn401(e);
      setFailed(e);
    } finally {
      setBusy(false);
    }
  }

  const remove = (answer: SavedAnswer) =>
    act(async () => {
      await deleteAnswer(answer.question);
      update((now) => now.filter((a) => a.question !== answer.question));
      setDeleted({ answer, at: answers.indexOf(answer) });
    });

  /** Kept for the job it was saved at, and no longer for every job. */
  const toItsJob = (answer: SavedAnswer, jobId: string) =>
    act(async () => {
      await saveJobAnswer(jobId, { question: answer.question, answer: answer.answer });
      await deleteAnswer(answer.question);
      update((now) => now.filter((a) => a.question !== answer.question));
      setDeleted(null);
      onMoved();
    });

  const putBack = ({ answer, at }: { answer: SavedAnswer; at: number }) =>
    act(async () => {
      const fromJob = answer.source?.jobId;
      const { question } = answer;
      const back = await saveAnswer({
        question,
        answer: answer.answer,
        ...(fromJob && { fromJob }),
      });
      update((now) => withAnswer(now, back, at));
      setDeleted(null);
      setReturnTo(answer.question);
    });

  return (
    <section className="stack" aria-labelledby={heading}>
      <h3 id={heading}>For all jobs</h3>
      {answers.length === 0 && !deleted && (
        <p className="state-empty">
          No answers for all jobs yet. When you fill in a form with Joblify&rsquo;s browser
          extension, what you type is saved as you leave each field: for that job, and for all jobs
          when the question is the same everywhere.
        </p>
      )}
      {answers.length > 0 && (
        <ul className="plain-list answer-list">
          {answers.map((answer) => (
            <li key={answer.question} className="answer">
              {editing.has(answer.question) ? (
                <EditAnswer
                  saved={answer}
                  save={saveAnswer}
                  onCancel={() => stopEditing(answer.question)}
                  onSaved={(next) => {
                    changes.current += 1;
                    update((now) => withAnswer(now, next));
                    stopEditing(next.question);
                  }}
                />
              ) : (
                <>
                  <div className="answer-text">
                    <p className="field-label">{answer.question}</p>
                    <p className="excerpt">{answer.answer}</p>
                    {answer.source && <p className="hint">Saved at {answer.source.company}</p>}
                  </div>
                  <div className="answer-buttons">
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      ref={(button) => {
                        if (button) editButtons.current.set(answer.question, button);
                        else editButtons.current.delete(answer.question);
                      }}
                      onClick={() => {
                        setReturnTo(null);
                        setEditing((now) => new Set(now).add(answer.question));
                      }}
                    >
                      Edit<span className="visually-hidden"> {answer.question}</span>
                    </button>
                    <button
                      type="button"
                      className="quiet"
                      disabled={busy}
                      onClick={() => void remove(answer)}
                    >
                      Delete<span className="visually-hidden"> {answer.question}</span>
                    </button>
                    {answer.source && (
                      <button
                        type="button"
                        className="quiet"
                        disabled={busy}
                        onClick={() => void toItsJob(answer, answer.source!.jobId)}
                      >
                        Use for {answer.source.company} only
                        <span className="visually-hidden"> {answer.question}</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      {deleted && (
        <div role="status" className="notice">
          <span>Answer deleted.</span>
          <button
            ref={undo}
            type="button"
            className="quiet"
            disabled={busy}
            onClick={() => void putBack(deleted)}
          >
            Undo
          </button>
        </div>
      )}
      {failed !== null && <Problem error={failed} />}
    </section>
  );
}

/** The job answers to show: one kept for all jobs from the same job is shown there only. */
async function getOneJobAnswers(): Promise<JobAnswer[]> {
  const [forJobs, forAll] = await Promise.all([getJobAnswers(), getSavedAnswers()]);
  const alsoForAll = (a: JobAnswer) =>
    forAll.some(
      (all) =>
        all.source?.jobId === a.job.id &&
        questionKey(all.question) === questionKey(a.question) &&
        all.answer === a.answer,
    );
  return forJobs.filter((a) => !alsoForAll(a));
}

const keyOf = (a: JobAnswer) => `${a.job.id} ${a.question}`;

/** The job answers, each job's together, in the order Joblify gives them (by company). */
function byJob(answers: JobAnswer[]): { job: JobAnswer['job']; answers: JobAnswer[] }[] {
  const jobs = new Map<string, { job: JobAnswer['job']; answers: JobAnswer[] }>();
  for (const a of answers) {
    const group = jobs.get(a.job.id) ?? { job: a.job, answers: [] };
    group.answers.push(a);
    jobs.set(a.job.id, group);
  }
  return [...jobs.values()];
}

/**
 * The answers kept for one job only: what the user typed into its form. Change one, delete it, or
 * keep it for every job, unless it is about the company.
 */
function ForOneJob({ moved, onMoved }: { moved: number; onMoved: () => void }) {
  const endOn401 = useEndOn401();
  const { data: answers, error, reload, set } = useLoad(getOneJobAnswers);
  const [editing, setEditing] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<{ error: unknown; company: string } | null>(null);
  const [readAgain] = useState(() => async () => {
    const latest = await getOneJobAnswers().catch(() => null);
    if (latest !== null) set(latest);
  });
  useOnReturn(readAgain);
  useOnMoved(moved, readAgain);

  if (error) return <Problem error={error} onRetry={reload} />;
  // The list for all jobs says it is loading.
  if (answers === undefined || answers.length === 0) return null;

  async function act(answer: JobAnswer, action: () => Promise<void>) {
    setBusy(true);
    setFailed(null);
    try {
      await action();
    } catch (e) {
      endOn401(e);
      setFailed({ error: e, company: answer.job.company });
    } finally {
      setBusy(false);
    }
  }
  const stopEditing = (answer: JobAnswer) =>
    setEditing((now) => new Set([...now].filter((k) => k !== keyOf(answer))));

  const remove = (answer: JobAnswer) =>
    act(answer, async () => {
      await deleteJobAnswer(answer.job.id, answer.question);
      set(answers.filter((a) => keyOf(a) !== keyOf(answer)));
    });

  const forAllJobs = (answer: JobAnswer) =>
    act(answer, async () => {
      const { question } = answer;
      await saveAnswer({ question, answer: answer.answer, fromJob: answer.job.id });
      onMoved();
    });

  const aboutCompany =
    failed !== null &&
    isFailure(failed.error, 'refused') &&
    failed.error.problems.some((p) => p.includes('about one company'));

  return (
    <>
      {byJob(answers).map(({ job, answers: theirs }) => (
        <JobGroup key={job.id} job={job}>
          <ul className="plain-list answer-list">
            {theirs.map((answer) => (
              <li key={keyOf(answer)} className="answer">
                {editing.has(keyOf(answer)) ? (
                  <EditAnswer
                    saved={answer}
                    save={(input) => saveJobAnswer(job.id, input)}
                    onCancel={() => stopEditing(answer)}
                    onSaved={(next) => {
                      set(answers.map((a) => (keyOf(a) === keyOf(answer) ? { ...a, ...next } : a)));
                      stopEditing(answer);
                    }}
                  />
                ) : (
                  <>
                    <div className="answer-text">
                      <p className="field-label">{answer.question}</p>
                      <p className="excerpt">{answer.answer}</p>
                    </div>
                    <div className="answer-buttons">
                      <button
                        type="button"
                        className="quiet"
                        disabled={busy}
                        onClick={() => setEditing((now) => new Set(now).add(keyOf(answer)))}
                      >
                        Edit<span className="visually-hidden"> {answer.question}</span>
                      </button>
                      <button
                        type="button"
                        className="quiet"
                        disabled={busy}
                        onClick={() => void remove(answer)}
                      >
                        Delete<span className="visually-hidden"> {answer.question}</span>
                      </button>
                      <button
                        type="button"
                        className="quiet"
                        disabled={busy}
                        onClick={() => void forAllJobs(answer)}
                      >
                        Use for all jobs<span className="visually-hidden"> {answer.question}</span>
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
        </JobGroup>
      ))}
      {failed !== null &&
        (aboutCompany ? (
          <p role="alert" className="notice notice-warning">
            This answer is about {failed.company}, so it stays with that job only.
          </p>
        ) : (
          <Problem error={failed.error} />
        ))}
    </>
  );
}

function JobGroup({ job, children }: { job: JobAnswer['job']; children: ReactNode }) {
  const heading = useId();
  return (
    <section className="stack" aria-labelledby={heading}>
      <h3 id={heading}>
        Only for {job.title} at {job.company}
      </h3>
      {children}
    </section>
  );
}
