import type { Application, MoveApplication, SavedAnswer } from '@jobfily/shared';
import { type Ref, useEffect, useId, useRef, useState } from 'react';
import { AutofillSlot } from '../autofill/AutofillSlot';
import { useShownFills } from '../autofill/AutofillProvider';
import { placeLine } from '../shortlist/format';
import { useEndOn401 } from '../session';
import { Problem } from '../ui/states';
import { getJobAnswers } from './api';
import { dateLine, reasonLine } from './board';
import { MoveMenu } from './MoveMenu';

/** The answers kept for this job only, folded: read when they are opened, and when one is added. */
function Answers({ application: { jobId, keptAnswers, company } }: { application: Application }) {
  const endOn401 = useEndOn401();
  const [open, setOpen] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [answers, setAnswers] = useState<SavedAnswer[] | null>(null);
  const [failed, setFailed] = useState<unknown>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    getJobAnswers(jobId).then(
      (now) => {
        if (!live) return;
        setAnswers(now);
        setFailed(null);
      },
      (error: unknown) => {
        if (!live) return;
        endOn401(error);
        setFailed(error);
      },
    );
    return () => {
      live = false;
    };
    // `endOn401` only reads the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, jobId, keptAnswers, attempt]);

  if (keptAnswers === 0) return null;
  return (
    <details className="tracker-answers" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>
        {keptAnswers === 1 ? '1 answer' : `${keptAnswers} answers`} for {company} only
      </summary>
      {failed !== null ? (
        <Problem error={failed} onRetry={() => setAttempt((n) => n + 1)} />
      ) : answers === null ? (
        <p role="status">Loading…</p>
      ) : (
        <dl>
          {answers.map((a) => (
            <div key={a.question}>
              <dt>{a.question}</dt>
              <dd>{a.answer}</dd>
            </div>
          ))}
        </dl>
      )}
    </details>
  );
}

/**
 * One job on the tracker: its posting, where it stands, and what you can do with it. Removing a card
 * that holds more than a saved job asks first. `problem` is why its last change did not go through.
 */
export function TrackerCard({
  application: a,
  busy,
  problem,
  onMove,
  onRemove,
  cardRef,
}: {
  application: Application;
  busy: boolean;
  problem: string | null;
  onMove: (move: MoveApplication) => void;
  onRemove: () => void;
  /** The card itself, so the board can move the keyboard's focus to it. */
  cardRef: Ref<HTMLElement>;
}) {
  // Remove asks first, and the keyboard goes with the question: to Keep, then back to Remove.
  const [asking, setAsking] = useState<'no' | 'yes' | 'kept'>('no');
  const keepButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const question = useId();
  useEffect(() => {
    if (asking === 'yes') keepButton.current?.focus();
    if (asking === 'kept') removeButton.current?.focus();
  }, [asking]);
  const { filled } = useShownFills().viewOf(a.jobId);
  const place = placeLine(a.countries, a.arrangement);
  const reason = reasonLine(a);
  const holdsMore = a.stage !== 'saved' || a.appliedAt !== null || a.keptAnswers > 0;
  return (
    <li>
      <article ref={cardRef} tabIndex={-1} aria-label={a.title} className="tracker-card">
        <h3 className="tracker-title">
          {a.url === null ? (
            a.title
          ) : (
            <a href={a.url} target="_blank" rel="noreferrer noopener">
              {a.title}
              <span className="visually-hidden"> (opens the posting in a new tab)</span>
            </a>
          )}
        </h3>
        <p className="job-meta">
          <span className="job-company">{a.company}</span>
          {place && <span>{place}</span>}
        </p>
        <p className="job-meta">
          <span>{dateLine(a, new Date())}</span>
          {reason && <span className="tracker-reason">{reason}</span>}
        </p>
        <AutofillSlot
          job={{ id: a.jobId, title: a.title, url: a.url }}
          stage={a.stage}
          place="card"
          onSave={() => undefined}
          onMove={onMove}
        />
        <Answers application={a} />
        {problem && (
          <p role="alert" className="tracker-problem">
            {problem}
          </p>
        )}
        {asking === 'yes' ? (
          <div className="tracker-ask">
            <p id={question}>
              Remove this job{a.keptAnswers > 0 && ' and the answers kept for it'}? This cannot be
              undone.
            </p>
            <div className="tracker-actions">
              <button type="button" className="danger" disabled={busy} onClick={onRemove}>
                Yes, remove
              </button>
              <button
                ref={keepButton}
                type="button"
                aria-describedby={question}
                onClick={() => setAsking('kept')}
              >
                Keep
              </button>
            </div>
          </div>
        ) : (
          <div className="tracker-actions">
            {a.stage === 'saved' && (
              <button
                type="button"
                className={filled || a.url === null ? 'primary' : undefined}
                disabled={busy}
                onClick={() => onMove({ stage: 'applied' })}
              >
                Mark applied
              </button>
            )}
            <MoveMenu stage={a.stage} disabled={busy} onMove={(stage) => onMove({ stage })} />
            <button
              ref={removeButton}
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => (holdsMore ? setAsking('yes') : onRemove())}
            >
              Remove
            </button>
          </div>
        )}
      </article>
    </li>
  );
}
