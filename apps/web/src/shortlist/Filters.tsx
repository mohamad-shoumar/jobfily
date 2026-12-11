import type { FormEvent, Ref } from 'react';
import { Drawer } from '../ui/Drawer';
import { Problem } from '../ui/states';
import { FilterFields } from './FilterFields';
import { filtersSet, filtersSetLabel, type ShortlistForm } from './form';

/**
 * The button that opens the filters drawer, saying how many filters are set. Small screens only:
 * wide ones show the filters beside the list.
 */
export function FiltersButton({
  form,
  open,
  onOpen,
  ref,
}: {
  form: ShortlistForm;
  open: boolean;
  onOpen: () => void;
  /** Focused again when the drawer closes after a search or save. */
  ref?: Ref<HTMLButtonElement>;
}) {
  const count = filtersSet(form);
  return (
    <button
      ref={ref}
      type="button"
      className="primary filters-button"
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`Filters, ${filtersSetLabel(form)}`}
      onClick={onOpen}
    >
      Filters
      {count > 0 && (
        <span className="filters-count" aria-hidden="true">
          {count}
        </span>
      )}
    </button>
  );
}

interface FormProps {
  form: ShortlistForm;
  set: (patch: Partial<ShortlistForm>) => void;
  onSubmit: (event: FormEvent) => void;
  submitLabel: string;
  /** The search or save is on its way: the button does nothing then, but keeps the focus. */
  busy: boolean;
  /** Why the last search or save failed; shown inside the form, which stays open to fix it. */
  problem: unknown;
  onRetry?: () => void;
}

/** The filters as a card on the page: the public shortlist's first search. */
export function FiltersCard({
  form,
  set,
  onSubmit,
  submitLabel,
  busy,
  problem,
  onRetry,
}: FormProps) {
  return (
    <form onSubmit={onSubmit} aria-label="Filters" className="filters-form card">
      <FilterFields form={form} set={set} />
      {problem !== null && <Problem error={problem} onRetry={onRetry} />}
      <div className="actions">
        <button type="submit" className="primary" aria-disabled={busy} aria-busy={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

/** The filters beside the list, on wide screens: always open, applied with the button under them. */
export function FiltersPanel({
  form,
  set,
  onSubmit,
  submitLabel,
  busy,
  problem,
  onRetry,
}: FormProps) {
  return (
    <form onSubmit={onSubmit} aria-label="Filters" className="filters-form in-rail">
      <FilterFields form={form} set={set} />
      <div className="rail-foot">
        {problem !== null && <Problem error={problem} onRetry={onRetry} />}
        <button type="submit" className="primary" aria-disabled={busy} aria-busy={busy}>
          {submitLabel}
        </button>
      </div>
    </form>
  );
}

/** The filters in a drawer, the button to apply them kept in view at the bottom. */
export function FiltersDrawer({
  open,
  onClose,
  ...props
}: FormProps & { open: boolean; onClose: () => void }) {
  const { form, set, onSubmit, submitLabel, busy, problem, onRetry } = props;
  return (
    <Drawer open={open} onClose={onClose} title="Filters">
      <form onSubmit={onSubmit} aria-label="Filters" className="filters-form in-drawer">
        <div className="drawer-body">
          <FilterFields form={form} set={set} />
        </div>
        <div className="drawer-foot">
          {problem !== null && <Problem error={problem} onRetry={onRetry} />}
          <button type="submit" className="primary grow" aria-disabled={busy} aria-busy={busy}>
            {submitLabel}
          </button>
          <button type="button" onClick={onClose}>
            Cancel
          </button>
        </div>
      </form>
    </Drawer>
  );
}
