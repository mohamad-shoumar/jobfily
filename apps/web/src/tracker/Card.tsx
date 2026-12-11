import type { Application, MoveApplication } from '@jobfily/shared';
import { type Ref, useState } from 'react';
import { AutofillSlot } from '../autofill/AutofillSlot';
import { useShownFills } from '../autofill/AutofillProvider';
import { placeLine } from '../shortlist/format';
import { dateLine, reasonLine } from './board';
import { MoveMenu } from './MoveMenu';

/** How many answers are kept for this job only. */
function Answers({ application: { keptAnswers, company } }: { application: Application }) {
  if (keptAnswers === 0) return null;
  return (
    <p className="job-meta">
      {keptAnswers === 1 ? '1 answer' : `${keptAnswers} answers`} for {company} only
    </p>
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
  const [asking, setAsking] = useState(false);
  const { ended, problem: stopped } = useShownFills().viewOf(a.jobId);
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
        {asking ? (
          <div className="tracker-ask">
            <p>
              Remove this job{a.keptAnswers > 0 && ' and the answers kept for it'}? This cannot be
              undone.
            </p>
            <div className="tracker-actions">
              <button type="button" className="danger" disabled={busy} onClick={onRemove}>
                Yes, remove
              </button>
              <button type="button" onClick={() => setAsking(false)}>
                Keep
              </button>
            </div>
          </div>
        ) : (
          <div className="tracker-actions">
            {a.stage === 'saved' && (
              <button
                type="button"
                className={(ended && !stopped) || a.url === null ? 'primary' : undefined}
                disabled={busy}
                onClick={() => onMove({ stage: 'applied' })}
              >
                Mark applied
              </button>
            )}
            <MoveMenu stage={a.stage} disabled={busy} onMove={(stage) => onMove({ stage })} />
            <button
              type="button"
              className="quiet"
              disabled={busy}
              onClick={() => (holdsMore ? setAsking(true) : onRemove())}
            >
              Remove
            </button>
          </div>
        )}
      </article>
    </li>
  );
}
