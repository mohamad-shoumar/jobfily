import { useEffect } from 'react';

/** Calls `check`, a stable function, when the user comes back to this page from another tab or app. */
export function useOnReturn(check: () => void) {
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'visible') check();
    };
    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onReturn);
    return () => {
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onReturn);
    };
  }, [check]);
}
