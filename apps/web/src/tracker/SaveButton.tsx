import type { ApplicationStage } from '@jobfily/shared';

function BookmarkIcon({ filled }: { filled: boolean }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        d="M6 4h12v16l-6-4.5L6 20z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Saves a job to the tracker, and takes it back with a second click while it is only saved. A job
 * further on has no button here: its stage is shown instead, and it moves on the tracker. `icon` is
 * the round button of a shortlist row.
 */
export function SaveButton({
  title,
  stage,
  onToggle,
  icon = false,
}: {
  title: string;
  /** Where the job stands; undefined when it is not on the tracker. */
  stage: ApplicationStage | undefined;
  onToggle: () => void;
  icon?: boolean;
}) {
  if (stage !== undefined && stage !== 'saved') return null;
  const saved = stage === 'saved';
  const word = saved ? 'Saved' : 'Save';
  return (
    <button
      type="button"
      className={icon ? 'round-button save-button' : 'save-button'}
      aria-pressed={saved}
      aria-label={icon ? `${word}: ${title}` : undefined}
      title={saved ? 'Saved to your tracker. Click to take it back' : 'Save to your tracker'}
      onClick={onToggle}
    >
      <BookmarkIcon filled={saved} />
      {!icon && word}
    </button>
  );
}
