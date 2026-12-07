import type { SavedFiltersResponse } from '@jobfily/shared';
import { type FormEvent, useState } from 'react';
import { useEndOn401 } from '../session';
import { FilterFields } from '../shortlist/FilterFields';
import { EMPTY_FORM, type ShortlistForm, toSaved } from '../shortlist/form';
import { Problem } from '../ui/states';
import { saveFilters } from './api';

/**
 * After the first sign-in: what you are looking for (roles, levels, place, arrangement, skills),
 * saved as your filters; then the app shows your shortlist.
 */
export function Onboarding({ onSaved }: { onSaved: (saved: SavedFiltersResponse) => void }) {
  const endOn401 = useEndOn401();
  const [form, setForm] = useState<ShortlistForm>(EMPTY_FORM);
  const [problem, setProblem] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setProblem(null);
    try {
      onSaved(await saveFilters(toSaved(form)));
    } catch (error) {
      endOn401(error);
      setProblem(error);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Onboarding" className="stack narrow">
      <header className="page-head">
        <h1>What are you looking for?</h1>
        <p className="muted">
          Pick one role at least. Every other filter is optional, and you can change them later from
          your shortlist.
        </p>
      </header>
      <form onSubmit={save} aria-label="Your filters" className="filters-form card">
        <FilterFields
          form={form}
          set={(patch) => setForm((f) => ({ ...f, ...patch }))}
          withDate={false}
        />
        {problem !== null && <Problem error={problem} />}
        <div className="actions">
          <button type="submit" className="primary" disabled={saving} aria-busy={saving}>
            Show my shortlist
          </button>
        </div>
      </form>
    </section>
  );
}
