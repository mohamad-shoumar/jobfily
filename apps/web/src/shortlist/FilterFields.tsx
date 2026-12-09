import { SHORTLIST_ARRANGEMENTS, SHORTLIST_LEVELS, SHORTLIST_ROLES } from '@jobfily/shared';
import { useId } from 'react';
import { ARRANGEMENT_NAMES, LEVEL_NAMES, ROLE_NAMES, type ShortlistForm } from './form';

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
    <fieldset className="choices">
      <legend>{props.legend}</legend>
      <div className="choice-list">
        {props.values.map((value) => (
          <label key={value} className="choice">
            <input
              type="checkbox"
              value={value}
              checked={props.chosen.includes(value)}
              onChange={(e) => props.onChange(toggle(props.chosen, value, e.target.checked))}
            />
            <span>{props.names[value]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * The filters, shared by the shortlist and onboarding: roles, levels, arrangement, place, skills
 * and, unless left out, the date window.
 */
export function FilterFields({
  form,
  set,
  withDate = true,
}: {
  form: ShortlistForm;
  set: (patch: Partial<ShortlistForm>) => void;
  withDate?: boolean;
}) {
  const id = useId();
  return (
    <div className="filter-fields">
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
      <fieldset className="choices">
        <legend>Place</legend>
        <label className="field">
          <span className="field-label">Countries</span>
          <input
            value={form.countries}
            placeholder="DE, GB"
            autoComplete="off"
            aria-describedby={`${id}-countries`}
            onChange={(e) => set({ countries: e.target.value })}
          />
        </label>
        <p id={`${id}-countries`} className="hint">
          Two-letter codes. Empty means any place.
        </p>
        <label className="choice">
          <input
            type="checkbox"
            checked={form.remote}
            onChange={(e) => set({ remote: e.target.checked })}
          />
          <span>Remote jobs too</span>
        </label>
      </fieldset>
      <label className="field">
        <span className="field-label">Your skills</span>
        <input
          value={form.skills}
          placeholder="Go, PostgreSQL"
          autoComplete="off"
          aria-describedby={`${id}-skills`}
          onChange={(e) => set({ skills: e.target.value })}
        />
      </label>
      <p id={`${id}-skills`} className="hint">
        Separated by commas. They put the jobs that name them first; they hide nothing.
      </p>
      {withDate && (
        <label className="field">
          <span className="field-label">Listed within</span>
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
      )}
    </div>
  );
}
