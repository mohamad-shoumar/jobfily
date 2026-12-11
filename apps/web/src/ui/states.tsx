import type { ReactNode } from 'react';
import { isFailure } from '../http';
import { canRetry, messageFor } from '../messages';
import { hasUnsavedChanges } from '../navigation';

/** Waiting for the api. */
export function Loading({ children }: { children: ReactNode }) {
  return (
    <p className="state state-loading" role="status" aria-live="polite">
      {children}
    </p>
  );
}

const SIGN_IN_ELSEWHERE =
  'You are signed out. Nothing you wrote is lost: sign in again in another tab, then save here.';

/**
 * Something failed: the app's own sentence for it (never the api's text), and Try again when trying
 * again may work. Signed out with something not saved, the page stays as it is, and says what to do.
 */
export function Problem({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const keepsTyping = isFailure(error, 'signed_out') && hasUnsavedChanges();
  return (
    <div className="state state-error">
      <p role="alert">{keepsTyping ? SIGN_IN_ELSEWHERE : messageFor(error)}</p>
      {onRetry && canRetry(error) && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
