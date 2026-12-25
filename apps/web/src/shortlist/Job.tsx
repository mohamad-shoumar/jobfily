import type { MoveApplication, MyShortlistJob, ShortlistJob } from '@jobfily/shared';
import type { Ref } from 'react';
import { AutofillSaid } from '../autofill/AutofillProvider';
import { AutofillSlot, canFill, NeedsYou } from '../autofill/AutofillSlot';
import { STAGE_NAMES } from '../tracker/board';
import { SaveButton } from '../tracker/SaveButton';
import { Drawer } from '../ui/Drawer';
import { formatDay, highlight, levelLine, placeLine } from './format';
import { ARRANGEMENT_NAMES, ROLE_NAMES } from './form';

/** The posting's link, opened in a new tab; it names the job for screen readers. */
function PostingLink({
  job,
  children,
  className,
}: {
  job: ShortlistJob;
  children: string;
  className?: string;
}) {
  if (!job.url) return null;
  return (
    <a href={job.url} target="_blank" rel="noreferrer noopener" className={className}>
      {children}
      <span className="visually-hidden">: {job.title} (opens in a new tab)</span>
    </a>
  );
}

function CloseIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M6 6l12 12M18 6 6 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** The skills of yours a job names, as chips. */
function Skills({ job }: { job: ShortlistJob }) {
  if (job.matchedSkills.length === 0) return null;
  return (
    <p aria-label="Your skills it names" className="skills">
      <span className="skills-label">Names your skills:</span>
      {job.matchedSkills.map((s) => (
        <span key={s.name} className="chip">
          {s.name}
        </span>
      ))}
    </p>
  );
}

/** Why a Save did not go through. */
function SaveProblem({ text }: { text: string | null }) {
  return (
    text && (
      <p role="alert" className="tracker-problem">
        {text}
      </p>
    )
  );
}

/**
 * One job in the list: its title (which opens the drawer), then company, place, level, the day it
 * was listed and the posting's link on one line, and the skills of yours it names. Signed in, it
 * says where the job stands on your tracker, and round buttons save it there or set it aside ("not
 * for me") at once.
 */
export function JobRow({
  job,
  onOpen,
  onSave,
  onMove,
  saveProblem = null,
  onHide,
  openRef,
  leaving = false,
  problem,
}: {
  job: MyShortlistJob;
  onOpen: () => void;
  /** Saves the job to your tracker, or takes it back. */
  onSave?: () => void;
  /** Moves it on your tracker: applied, or closed. */
  onMove?: (move: MoveApplication) => void;
  /** Why the last Save did not go through. */
  saveProblem?: string | null;
  onHide?: () => void;
  /** Set aside, on its way out of the list. */
  leaving?: boolean;
  /** The title's button, so the list can move the keyboard's focus to it. */
  openRef?: Ref<HTMLButtonElement>;
  /** Why it is still here: "Not for me" did not work. */
  problem?: string;
}) {
  const place = placeLine(job.countries, job.arrangement);
  const level = levelLine(job.level, job.yearsMin);
  return (
    <li>
      <article aria-label={job.title} className={leaving ? 'job-row leaving' : 'job-row'}>
        <div className="job-main">
          <h3 className="job-title">
            <button
              ref={openRef}
              type="button"
              className="job-open"
              aria-haspopup="dialog"
              onClick={onOpen}
            >
              {job.title}
            </button>
          </h3>
          <p className="job-meta">
            <span className="job-company">{job.company}</span>
            {place && <span>{place}</span>}
            {level && <span className="job-level">{level}</span>}
            <span>Listed {formatDay(job.listedAt)}</span>
            {job.url && (
              <span>
                <PostingLink job={job}>Posting ↗</PostingLink>
              </span>
            )}
            {job.stage && <span className="job-stage">{STAGE_NAMES[job.stage]}</span>}
          </p>
          <Skills job={job} />
          {problem && (
            <p role="alert" className="job-problem">
              Still on your list. {problem}
            </p>
          )}
          <SaveProblem text={saveProblem} />
          {onSave && onMove && (
            <AutofillSlot
              job={job}
              stage={job.stage}
              place="row"
              onSave={() => job.stage === undefined && onSave()}
              onMove={onMove}
            />
          )}
        </div>
        {(onSave || onHide) && (
          <div className="row-buttons">
            {onSave && <SaveButton icon title={job.title} stage={job.stage} onToggle={onSave} />}
            {onHide && (
              <button
                type="button"
                className="round-button"
                aria-label={`Not for me: ${job.title}`}
                title="Not for me"
                onClick={onHide}
              >
                <CloseIcon />
              </button>
            )}
          </div>
        )}
      </article>
    </li>
  );
}

/**
 * The job in a drawer: its tags, the skills of yours it names, and the posting's text with those
 * words marked. Then open the posting, Save and Not for me (signed in), and the next job.
 */
export function JobDrawer({
  job,
  onClose,
  onSave,
  onMove,
  saveProblem = null,
  onHide,
  onNext,
  problem,
}: {
  job: MyShortlistJob | null;
  onClose: () => void;
  onSave?: () => void;
  onMove?: (move: MoveApplication) => void;
  saveProblem?: string | null;
  /** A job set aside from here that is still on the list, and why. */
  problem?: { title: string; why: string };
  onHide?: () => void;
  /** Absent on the last job. */
  onNext?: () => void;
}) {
  const quotes = job
    ? [...job.reasons.map((r) => r.quote ?? ''), ...job.matchedSkills.map((s) => s.quote ?? '')]
    : [];
  const signedIn = onSave !== undefined && onMove !== undefined;
  const fills = signedIn && canFill(job?.stage);
  const posting =
    job &&
    (job.url ? (
      <PostingLink job={job} className={fills ? 'button' : 'button primary grow'}>
        Open the posting ↗
      </PostingLink>
    ) : (
      <p className="muted grow">The posting is no longer online.</p>
    ));
  return (
    <Drawer
      open={job !== null}
      onClose={onClose}
      title={job?.title ?? ''}
      shows={job?.stage}
      footer={
        job && (
          <>
            {fills ? (
              <AutofillSlot
                job={job}
                stage={job.stage}
                place="drawer"
                onSave={() => job.stage === undefined && onSave()}
                onMove={onMove}
              >
                {posting}
              </AutofillSlot>
            ) : (
              posting
            )}
            {onSave && <SaveButton title={job.title} stage={job.stage} onToggle={onSave} />}
            {onHide && (
              <button type="button" onClick={onHide}>
                Not for me
              </button>
            )}
            {onNext && (
              <button type="button" className="next-job" onClick={onNext}>
                Next job
              </button>
            )}
          </>
        )
      }
    >
      {job && (
        // A new job starts at its top, not where the one before was scrolled to.
        <div key={job.id} className="drawer-body">
          {signedIn && <AutofillSaid />}
          {problem && (
            <p role="alert" className="job-problem">
              {problem.title} is still on your list. {problem.why}
            </p>
          )}
          <p className="muted">
            <span className="job-company">{job.company}</span> · listed {formatDay(job.listedAt)}
            {job.stage && job.stage !== 'saved' && (
              <>
                {' '}
                · <span className="job-stage">{STAGE_NAMES[job.stage]}</span>
              </>
            )}
          </p>
          <SaveProblem text={saveProblem} />
          {fills && <NeedsYou jobId={job.id} />}
          <dl className="job-facts">
            <div>
              <dt className="label">Role</dt>
              <dd>{ROLE_NAMES[job.role]}</dd>
            </div>
            <div>
              <dt className="label">Level</dt>
              <dd>{levelLine(job.level, job.yearsMin) || 'Not stated'}</dd>
            </div>
            <div>
              <dt className="label">Work</dt>
              <dd>{job.arrangement ? ARRANGEMENT_NAMES[job.arrangement] : 'Not stated'}</dd>
            </div>
            <div>
              <dt className="label">Place</dt>
              <dd>{placeLine(job.countries, null) || 'Not stated'}</dd>
            </div>
          </dl>
          <Skills job={job} />
          {job.excerpt && (
            <section className="stack" aria-labelledby={`text-${job.id}`}>
              <h3 id={`text-${job.id}`} className="label">
                From the posting
              </h3>
              <p className="excerpt">
                {highlight(job.excerpt, quotes).map((piece, i) =>
                  piece.mark ? <mark key={i}>{piece.text}</mark> : piece.text,
                )}
              </p>
            </section>
          )}
        </div>
      )}
    </Drawer>
  );
}
