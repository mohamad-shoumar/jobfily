import type { ApplicationStage, MoveApplication } from '@jobfily/shared';
import type { ReactNode } from 'react';
import { installIn } from '../extension/browser';
import { CONNECT_FAILED, useConnect } from '../extension/use-connect';
import { useFills, useShownFills } from './AutofillProvider';
import { CANNOT } from './InstallDialog';

/** A job you have applied to, or closed, is not filled any more. */
export const canFill = (stage: ApplicationStage | undefined) =>
  stage === undefined || stage === 'saved';

/** Connect, for an extension that has no account yet. */
function Connect({ label }: { label: (text: string) => string | undefined }) {
  const { connect, busy, failed } = useConnect();
  return (
    <>
      <button type="button" aria-label={label('Connect')} aria-busy={busy} onClick={connect}>
        Connect
      </button>
      {failed && (
        <span role="alert" className="autofill-problem">
          {CONNECT_FAILED}
        </span>
      )}
    </>
  );
}

/** The questions the last fill left for the user, folded. */
export function NeedsYou({ jobId }: { jobId: string }) {
  const { needsYou: questions } = useShownFills().viewOf(jobId);
  if (questions.length === 0) return null;
  return (
    <details className="tracker-answers">
      <summary>
        {questions.length === 1 ? '1 question' : `${questions.length} questions`} left for you
      </summary>
      <ul>
        {questions.map((question, i) => (
          <li key={i}>{question}</li>
        ))}
      </ul>
    </details>
  );
}

/**
 * A job's Autofill: the button, how the last fill went, and what to do next. On the shortlist's rows,
 * in the job drawer and on the tracker's cards, for a job you have not applied to.
 */
export function AutofillSlot({
  job,
  stage,
  place,
  onSave,
  onMove,
  children,
}: {
  job: { id: string; title: string; /** Null once the posting is gone. */ url: string | null };
  /** Where the job stands on the tracker; undefined when it is not there. */
  stage: ApplicationStage | undefined;
  place: 'row' | 'drawer' | 'card';
  /** Puts the job on the tracker. */
  onSave: () => void;
  onMove: (move: MoveApplication) => void;
  /** More buttons, after the Autofill one. */
  children?: ReactNode;
}) {
  const fills = useFills();
  const shown = useShownFills();
  if (!canFill(stage)) return children;

  const { button, busy, status, problem, offer, ended, filled } = shown.viewOf(job.id);
  const where = shown.extension === null ? installIn(navigator) : 'yes';
  const text = where === 'yes' || busy ? button : CANNOT[where];
  // A list of rows has many of each button: the label says which job it is for.
  const label = (name: string) => (place === 'row' ? `${name}: ${job.title}` : undefined);
  return (
    <div className={`autofill autofill-${place}`}>
      {status && <p className={problem ? 'autofill-problem' : 'autofill-status'}>{status}</p>}
      {place === 'card' && <NeedsYou jobId={job.id} />}
      <div className="autofill-buttons">
        {job.url !== null && (
          <button
            type="button"
            className={place !== 'row' && !ended ? 'primary' : undefined}
            aria-label={label(text)}
            aria-disabled={busy}
            onClick={() => void fills.start(job, onSave)}
          >
            {text}
          </button>
        )}
        {offer === 'connect' && <Connect label={label} />}
        {offer === 'close' && (
          <button
            type="button"
            aria-label={label('Move to Closed')}
            onClick={() => onMove({ stage: 'closed', closedReason: 'job_closed' })}
          >
            Move to Closed
          </button>
        )}
        {/* The drawer has the posting's link beside it, and a card its own Mark applied. */}
        {offer === 'posting' && place !== 'drawer' && job.url !== null && (
          <a href={job.url} target="_blank" rel="noreferrer noopener" className="button">
            Open the posting ↗
            <span className="visually-hidden">: {job.title} (opens in a new tab)</span>
          </a>
        )}
        {ended && place !== 'card' && (
          <button
            type="button"
            className={filled ? 'primary' : undefined}
            aria-label={label('Mark applied')}
            onClick={() => onMove({ stage: 'applied' })}
          >
            Mark applied
          </button>
        )}
        {children}
      </div>
    </div>
  );
}
