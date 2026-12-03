import { SHORTLIST_ARRANGEMENTS, SHORTLIST_LEVELS, SHORTLIST_ROLES } from '@jobfily/shared';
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
  return (
    <>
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
      {withDate && (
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
      )}
    </>
  );
}
