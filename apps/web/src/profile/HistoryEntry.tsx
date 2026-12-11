import type { ReactNode } from 'react';
import { MonthField, TextBox } from './fields';
import { type JobDraft, period, type SchoolDraft } from './form';

interface EntryProps {
  /** "Job 1": its place in the list. */
  place: string;
  open: boolean;
  first: boolean;
  last: boolean;
  onToggle: () => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}

/** One job or school: a line that says what it is, its buttons, and its fields while open. */
function Entry({
  id,
  name,
  details,
  place,
  open,
  first,
  last,
  onToggle,
  onMove,
  onRemove,
  children,
}: EntryProps & { id: string; name: string; details: string; children: ReactNode }) {
  const called = <span className="visually-hidden"> {name || place}</span>;
  return (
    <li data-entry={id}>
      <div role="group" aria-label={place} className="history-entry">
        <div className="history-entry-head">
          <p className="history-entry-name">
            <strong>{name || place}</strong>
            {details && <span className="hint">{details}</span>}
          </p>
          <div className="history-entry-buttons">
            {!(first && last) && (
              <>
                <button
                  type="button"
                  id={`${id}-up`}
                  className="quiet icon"
                  disabled={first}
                  onClick={() => onMove(-1)}
                >
                  <span aria-hidden="true">↑</span>
                  <span className="visually-hidden">Move up</span>
                  {called}
                </button>
                <button
                  type="button"
                  id={`${id}-down`}
                  className="quiet icon"
                  disabled={last}
                  onClick={() => onMove(1)}
                >
                  <span aria-hidden="true">↓</span>
                  <span className="visually-hidden">Move down</span>
                  {called}
                </button>
              </>
            )}
            <button type="button" className="quiet" aria-expanded={open} onClick={onToggle}>
              {open ? 'Close' : 'Edit'}
              {called}
            </button>
            <button type="button" className="quiet" onClick={onRemove}>
              Remove{called}
            </button>
          </div>
        </div>
        {open && <div className="stack">{children}</div>}
      </div>
    </li>
  );
}

const listed = (parts: (string | false)[], separator: string) =>
  parts
    .map((p) => p && p.trim())
    .filter(Boolean)
    .join(separator);

/** One job of the work history. */
export function JobEntry({
  job,
  problems = {},
  onChange,
  ...entry
}: EntryProps & {
  job: JobDraft;
  problems?: Record<string, string>;
  onChange: (change: Partial<JobDraft>) => void;
}) {
  return (
    <Entry
      {...entry}
      id={job.id}
      name={listed([job.title, job.company], ', ')}
      details={listed([period(job), job.location], ' · ')}
    >
      <div className="form-grid">
        <TextBox
          label="Job title"
          value={job.title}
          error={problems.title}
          onChange={(title) => onChange({ title })}
        />
        <TextBox
          label="Company"
          value={job.company}
          error={problems.company}
          onChange={(company) => onChange({ company })}
        />
        <MonthField
          label="Start"
          value={job.start}
          error={problems.start}
          onChange={(start) => onChange({ start })}
        />
        {!job.current && (
          <MonthField
            label="End"
            value={job.end}
            error={problems.end}
            onChange={(end) => onChange({ end })}
          />
        )}
      </div>
      <label className="check-line">
        <input
          type="checkbox"
          checked={job.current}
          onChange={(e) => onChange({ current: e.target.checked })}
        />
        I work here now
      </label>
      <TextBox
        label="Location"
        value={job.location}
        error={problems.location}
        hint="As a form would show it, like Porto, Portugal or Remote."
        onChange={(location) => onChange({ location })}
      />
      <TextBox
        label="What you did"
        value={job.description}
        error={problems.description}
        rows={6}
        onChange={(description) => onChange({ description })}
      />
    </Entry>
  );
}

/** One school of the work history. */
export function SchoolEntry({
  school,
  problems = {},
  onChange,
  ...entry
}: EntryProps & {
  school: SchoolDraft;
  problems?: Record<string, string>;
  onChange: (change: Partial<SchoolDraft>) => void;
}) {
  return (
    <Entry
      {...entry}
      id={school.id}
      name={school.school.trim()}
      details={listed([listed([school.degree, school.field], ', '), period(school)], ' · ')}
    >
      <TextBox
        label="School"
        value={school.school}
        error={problems.school}
        onChange={(name) => onChange({ school: name })}
      />
      <div className="form-grid">
        <TextBox
          label="Degree"
          value={school.degree}
          error={problems.degree}
          onChange={(degree) => onChange({ degree })}
        />
        <TextBox
          label="Subject"
          value={school.field}
          error={problems.field}
          onChange={(field) => onChange({ field })}
        />
        <MonthField
          label="Start"
          value={school.start}
          error={problems.start}
          onChange={(start) => onChange({ start })}
        />
        <MonthField
          label="End"
          hint="Or when you expect to finish."
          value={school.end}
          error={problems.end}
          onChange={(end) => onChange({ end })}
        />
      </div>
    </Entry>
  );
}
