import { AnswerInput, type SavedAnswer } from '@jobfily/shared';
import { type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import { useLeaveWarning } from '../navigation';
import { useEndOn401 } from '../session';
import { Loading, Problem } from '../ui/states';
import { useLoad } from '../ui/use-load';
import { useOnReturn } from '../ui/use-on-return';
import { deleteAnswer, getSavedAnswers, saveAnswer } from './api';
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
  onSaved,
  onCancel,
}: {
  saved: SavedAnswer;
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
      onSaved(await saveAnswer({ question: saved.question, answer }));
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

/**
 * The answers the extension may fill into every job's form: change one, or delete it, with Undo. New
 * ones come from the forms you fill in, so there is no Add here.
 */
export function SavedAnswers() {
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

  const putBack = ({ answer, at }: { answer: SavedAnswer; at: number }) =>
    act(async () => {
      const back = await saveAnswer({ question: answer.question, answer: answer.answer });
      update((now) => withAnswer(now, back, at));
      setDeleted(null);
      setReturnTo(answer.question);
    });

  return (
    <div className="stack">
      {answers.length === 0 && !deleted && (
        <p className="state-empty">
          No saved answers yet. When you fill in a form with Jobfily&rsquo;s browser extension, it
          offers to save what you type, so the next form can be filled for you.
        </p>
      )}
      {answers.length > 0 && (
        <ul className="plain-list answer-list">
          {answers.map((answer) => (
            <li key={answer.question} className="answer">
              {editing.has(answer.question) ? (
                <EditAnswer
                  saved={answer}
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
    </div>
  );
}
