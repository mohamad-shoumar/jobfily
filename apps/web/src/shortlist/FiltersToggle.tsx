import { filtersSetLabel, type ShortlistForm } from './form';

/**
 * The button the shortlist's filters fold behind below the layout's breakpoint, saying how many are
 * set; it opens them in place. On wide screens CSS hides it and the filters always show
 * (`.filters-toggle`, `.filters-folded` in components.css), so the page needs no screen-size check.
 */
export function FiltersToggle({
  form,
  open,
  controls,
  onToggle,
}: {
  form: ShortlistForm;
  open: boolean;
  /** The filters form's id. */
  controls: string;
  onToggle: () => void;
}) {
  const label = filtersSetLabel(form);
  return (
    <button
      type="button"
      className="filters-toggle"
      aria-expanded={open}
      aria-controls={controls}
      aria-label={`Filters, ${label}`}
      onClick={onToggle}
    >
      <span>Filters</span>
      <span className="filters-toggle-count">{label}</span>
    </button>
  );
}
