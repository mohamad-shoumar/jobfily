import { AnswerInput, type SavedAnswer } from '@jobfily/shared';
import { type SubmitEvent, useEffect, useId, useRef, useState } from 'react';
import { useLeaveWarning } from '../navigation';
import { useEndOn401 } from '../session';
import { Loading, Problem } from '../ui/states';
import { useLoad } from '../ui/use-load';
import { deleteAnswer, getSavedAnswers, saveAnswer } from './api';
import { FieldError } from './fields';

const MAX_ANSWER = 5000;

function answerProblem(answer: string): string | null {
  if (answer.trim() === '') return 'Enter an answer, or delete it instead.';
  if (!AnswerInput.shape.answer.safeParse(answer).success)
    return `At most ${MAX_ANSWER.toLocaleString('en')} characters. This has ${answer.trim().length.toLocaleString('en')}.`;
  return null;
}

/** One answer being changed. */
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
  const [answer, setAnswer] = useState(saved.answer);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  useLeaveWarning(answer !== saved.answer);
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
          setAnswer(e.target.value);
          if (problem) setProblem(answerProblem(e.target.value));
        }}
      />
      {problem && <FieldError id={`${id}-error`}>{problem}</FieldError>}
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

/**
 * The answers the extension may fill into every job's form: change one, or delete it, with Undo. New
 * ones come from the forms you fill in, so there is no Add here.
 */
export function SavedAnswers() {
  const endOn401 = useEndOn401();
  const { data: answers, error, loading, reload, set } = useLoad(getSavedAnswers);
  const [editing, setEditing] = useState<string | null>(null);
  const [deleted, setDeleted] = useState<SavedAnswer | null>(null);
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

  if (error) return <Problem error={error} onRetry={reload} />;
  if (loading || answers === undefined) return <Loading>Loading your saved answers…</Loading>;

  function stopEditing(question: string) {
    setEditing(null);
    setReturnTo(question);
  }

  async function act(action: () => Promise<void>) {
    setBusy(true);
    setFailed(null);
    setReturnTo(null);
    try {
      await action();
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
      set(answers.filter((a) => a !== answer));
      setDeleted(answer);
    });

  const putBack = (answer: SavedAnswer) =>
    act(async () => {
      await saveAnswer({ question: answer.question, answer: answer.answer });
      set(await getSavedAnswers());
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
              {editing === answer.question ? (
                <EditAnswer
                  saved={answer}
                  onCancel={() => stopEditing(answer.question)}
                  onSaved={(next) => {
                    set(answers.map((a) => (a === answer ? next : a)));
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
                        setEditing(answer.question);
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
