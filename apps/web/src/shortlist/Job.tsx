import type { ShortlistJob } from '@jobfily/shared';
import { Drawer } from '../ui/Drawer';
import { formatDay, highlight, levelLine, notStatedLine, placeLine, reasonLine } from './format';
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

/**
 * One job in the list: its title (which opens the drawer), company, place, level and the posting's
 * link, why it is on the list in the posting's own words, your skills it names, what it does not
 * state, and Not for me when signed in.
 */
export function JobRow({
  job,
  onOpen,
  onHide,
}: {
  job: ShortlistJob;
  onOpen: () => void;
  onHide?: () => void;
}) {
  const place = placeLine(job.countries, job.arrangement);
  const level = levelLine(job.level, job.yearsMin);
  const notStated = notStatedLine(job.notStated);
  return (
    <li>
      <article aria-label={job.title} className="job-row">
        <div className="job-main">
          <h3 className="job-title">
            <button type="button" className="job-open" aria-haspopup="dialog" onClick={onOpen}>
              {job.title}
            </button>
          </h3>
          <p className="job-meta">
            <span className="job-company">{job.company}</span>
            {place && <span>{place}</span>}
            {level && <span>{level}</span>}
            {job.url && (
              <span>
                <PostingLink job={job}>Posting ↗</PostingLink>
              </span>
            )}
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
              <span className="skills-label">Your skills:</span>
              {job.matchedSkills.map((s) => (
                <span key={s.name} className="chip">
                  {s.name}
                </span>
              ))}
            </p>
          )}
          {notStated && (
            <p aria-label="Not stated" className="not-stated">
              {notStated}
            </p>
          )}
        </div>
        {onHide && (
          <div className="row-actions">
            <button type="button" onClick={onHide}>
              Not for me<span className="visually-hidden">: {job.title}</span>
            </button>
          </div>
        )}
      </article>
    </li>
  );
}

/**
 * The job in a drawer: its tags, what the posting does not say, why it is on your list with the
 * posting's words, your skills, and the posting's text with those words marked. Then open the
 * posting, Not for me (signed in), and the next job.
 */
export function JobDrawer({
  job,
  onClose,
  onHide,
  onNext,
}: {
  job: ShortlistJob | null;
  onClose: () => void;
  onHide?: () => void;
  /** Absent on the last job. */
  onNext?: () => void;
}) {
  const quotes = job
    ? [...job.reasons.map((r) => r.quote ?? ''), ...job.matchedSkills.map((s) => s.quote ?? '')]
    : [];
  return (
    <Drawer
      open={job !== null}
      onClose={onClose}
      title={job?.title ?? ''}
      footer={
        job && (
          <>
            {job.url ? (
              <PostingLink job={job} className="button primary grow">
                Open the posting ↗
              </PostingLink>
            ) : (
              <p className="muted grow">The posting is no longer online.</p>
            )}
            {onHide && (
              <button type="button" onClick={onHide}>
                Not for me
              </button>
            )}
            {onNext && (
              <button type="button" onClick={onNext}>
                Next job
              </button>
            )}
          </>
        )
      }
    >
      {job && (
        <div className="drawer-body">
          <p className="muted">
            <span className="job-company">{job.company}</span> · listed {formatDay(job.listedAt)}
          </p>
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
          {job.notStated.length > 0 && <p className="not-stated">{notStatedLine(job.notStated)}</p>}

          <section className="stack" aria-labelledby={`why-${job.id}`}>
            <h3 id={`why-${job.id}`} className="label">
              Why it is on your list
            </h3>
            <ul className="why">
              {job.reasons.map((reason) => {
                const { text, quote } = reasonLine(reason);
                return (
                  <li key={reason.filter}>
                    <strong>{text}</strong>
                    {quote && (
                      <>
                        {' · the posting says '}
                        <q className="quote">{quote}</q>
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>

          {job.matchedSkills.length > 0 && (
            <section className="stack" aria-labelledby={`skills-${job.id}`}>
              <h3 id={`skills-${job.id}`} className="label">
                Your skills it names
              </h3>
              <ul className="why">
                {job.matchedSkills.map((s) => (
                  <li key={s.name}>
                    <strong>{s.name}</strong>
                    {s.quote && (
                      <>
                        {' · '}
                        <q className="quote">{s.quote}</q>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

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
