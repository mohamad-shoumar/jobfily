import {
  SHORTLIST_ARRANGEMENTS,
  SHORTLIST_LEVELS,
  SHORTLIST_ROLES,
  type ShortlistJob,
} from '@jobfily/shared';
import { type FormEvent, useState } from 'react';
import { getShortlist, ShortlistRefusal } from './api';
import { describeNotStated, describeReason } from './describe';
import {
  ARRANGEMENT_NAMES,
  EMPTY_FORM,
  LEVEL_NAMES,
  ROLE_NAMES,
  type ShortlistForm,
  type ShortlistQueryInput,
  toQuery,
} from './form';

function toggle<T>(list: T[], value: T, on: boolean): T[] {
  return on ? [...list, value] : list.filter((v) => v !== value);
}

function Checkboxes<T extends string>(props: {
  legend: string;
  values: readonly T[];
  names: Record<T, string>;
  chosen: T[];
  onChange: (chosen: T[]) => void;
}) {
  return (
    <fieldset>
      <legend>{props.legend}</legend>
      {props.values.map((value) => (
        <label key={value}>
          <input
            type="checkbox"
            checked={props.chosen.includes(value)}
            onChange={(e) => props.onChange(toggle(props.chosen, value, e.target.checked))}
          />
          {props.names[value]}
        </label>
      ))}
    </fieldset>
  );
}

function JobCard({ job }: { job: ShortlistJob }) {
  const notStated = describeNotStated(job.notStated);
  return (
    <li>
      <article aria-label={job.title}>
        <h3>
          {job.url ? (
            <a href={job.url} target="_blank" rel="noreferrer noopener">
              {job.title}
            </a>
          ) : (
            job.title
          )}
        </h3>
        <p>{job.company}</p>
        <ul aria-label="Reasons">
          {job.reasons.map((reason) => (
            <li key={reason.filter}>{describeReason(reason)}</li>
          ))}
        </ul>
        {job.matchedSkills.length > 0 && (
          <p aria-label="Your skills it names">
            Your skills: {job.matchedSkills.map((s) => s.name).join(', ')}
          </p>
        )}
        {notStated && <p aria-label="Not stated">{notStated}</p>}
      </article>
    </li>
  );
}

/** The shortlist: filters, then the ranked jobs, each with the reasons it is there (ADR 005). */
export function Shortlist() {
  const [form, setForm] = useState<ShortlistForm>(EMPTY_FORM);
  const [query, setQuery] = useState<ShortlistQueryInput | null>(null);
  const [jobs, setJobs] = useState<ShortlistJob[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [days, setDays] = useState<number | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function load(q: ShortlistQueryInput, cursor: string | null) {
    setLoading(true);
    setProblem(null);
    try {
      const page = await getShortlist(cursor ? { ...q, cursor } : q);
      setJobs((before) => (cursor ? [...before, ...page.jobs] : page.jobs));
      setNextCursor(page.nextCursor);
      setDays(page.postedWithinDays);
    } catch (error) {
      if (!cursor) setJobs([]);
      setProblem(error instanceof ShortlistRefusal ? error.problems.join('; ') : String(error));
    } finally {
      setLoading(false);
    }
  }

  function search(event: FormEvent) {
    event.preventDefault();
    const q = toQuery(form);
    setQuery(q);
    void load(q, null);
  }

  const set = (patch: Partial<ShortlistForm>) => setForm((f) => ({ ...f, ...patch }));
  return (
    <section aria-label="Shortlist">
      <h2>Shortlist</h2>
      <form onSubmit={search} aria-label="Filters">
        <Checkboxes
          legend="Roles"
          values={SHORTLIST_ROLES}
          names={ROLE_NAMES}
          chosen={form.roles}
          onChange={(roles) => set({ roles })}
        />
        <Checkboxes
          legend="Levels"
          values={SHORTLIST_LEVELS}
          names={LEVEL_NAMES}
          chosen={form.levels}
          onChange={(levels) => set({ levels })}
        />
        <Checkboxes
          legend="Arrangement"
          values={SHORTLIST_ARRANGEMENTS}
          names={ARRANGEMENT_NAMES}
          chosen={form.arrangements}
          onChange={(arrangements) => set({ arrangements })}
        />
        <fieldset>
          <legend>Place</legend>
          <label>
            Countries
            <input
              value={form.countries}
              placeholder="DE, GB"
              onChange={(e) => set({ countries: e.target.value })}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={form.remote}
              onChange={(e) => set({ remote: e.target.checked })}
            />
            Remote jobs too
          </label>
        </fieldset>
        <label>
          Your skills
          <input
            value={form.skills}
            placeholder="Go, PostgreSQL"
            onChange={(e) => set({ skills: e.target.value })}
          />
        </label>
        <label>
          Listed within
          <select
            value={form.postedWithinDays}
            onChange={(e) => set({ postedWithinDays: e.target.value })}
          >
            <option value="">30 days</option>
            <option value="7">7 days</option>
            <option value="90">90 days</option>
            <option value="365">a year</option>
          </select>
        </label>
        <button type="submit" disabled={loading}>
          Search
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
      {query && days !== null && !problem && (
        <p role="status" aria-label="Shortlist results">
          {jobs.length} jobs listed in the last {days} days{nextCursor ? ' so far' : ''}
        </p>
      )}
      <ol aria-label="Jobs">
        {jobs.map((job) => (
          <JobCard key={job.id} job={job} />
        ))}
      </ol>
      {query && nextCursor && (
        <button type="button" disabled={loading} onClick={() => void load(query, nextCursor)}>
          More jobs
        </button>
      )}
    </section>
  );
}
