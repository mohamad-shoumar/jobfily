import type { SavedFiltersResponse } from '@jobfily/shared';
import { type FormEvent, useState } from 'react';
import { FilterFields } from '../shortlist/FilterFields';
import { EMPTY_FORM, type ShortlistForm, toSaved } from '../shortlist/form';
import { Refusal, saveFilters } from './api';

/**
 * After the first sign-in: what you are looking for (roles, levels, place, arrangement, skills),
 * saved as your filters; then the app shows your shortlist.
 */
export function Onboarding({ onSaved }: { onSaved: (saved: SavedFiltersResponse) => void }) {
  const [form, setForm] = useState<ShortlistForm>(EMPTY_FORM);
  const [problem, setProblem] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setProblem(null);
    try {
      onSaved(await saveFilters(toSaved(form)));
    } catch (error) {
      setProblem(error instanceof Refusal ? error.problems.join('; ') : String(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-label="Onboarding">
      <h2>What are you looking for?</h2>
      <p>Pick one role at least. You can change these later on your shortlist.</p>
      <form onSubmit={save} aria-label="Your filters">
        <FilterFields
          form={form}
          set={(patch) => setForm((f) => ({ ...f, ...patch }))}
          withDate={false}
        />
        <button type="submit" disabled={saving}>
          Show my shortlist
        </button>
      </form>
      {problem && <p role="alert">{problem}</p>}
    </section>
  );
}
