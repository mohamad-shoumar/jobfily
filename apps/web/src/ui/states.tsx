import type { ReactNode } from 'react';
import { canRetry, messageFor } from '../messages';

/** Waiting for the api. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="state state-loading" role="status" aria-live="polite">
      {children}
    </p>
  );
}

/**
 * Something failed: the app's own sentence for it (never the api's text), and Try again when trying
 * again may work.
 */
export function Problem({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  return (
    <div className="state state-error">
      <p role="alert">{messageFor(error)}</p>
      {onRetry && canRetry(error) && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
