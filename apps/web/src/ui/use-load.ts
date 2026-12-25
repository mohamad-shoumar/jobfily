import { useCallback, useEffect, useState } from 'react';
import { isFailure } from '../http';
import { useSession } from '../session';

export interface Loaded<T> {
  /** The answer; undefined while loading or after a failure. */
  data: T | undefined;
  /** The failure, if the last try failed. */
  error: unknown;
  loading: boolean;
  /** Asks again (Try again). */
  reload: () => void;
  /** Replaces the answer after a change the page made itself. */
  set: (data: T) => void;
  /** The same, made from the answer as it is now: for changes that may cross. */
  update: (change: (now: T) => T) => void;
}

/**
 * Loads a signed-in page's data when it opens, and again on reload. A 401 ends the session (the
 * app then asks to sign in and comes back); any other failure is the page's to show. `load` must
 * be a stable function, such as one from an api module.
 */
export function useLoad<T>(load: () => Promise<T>): Loaded<T> {
  const { ended } = useSession();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ attempt: number; data?: T; error?: unknown } | null>(null);

  useEffect(() => {
    let live = true;
    load().then(
      (data) => live && setResult({ attempt, data }),
      (error: unknown) => {
        if (!live) return;
        if (isFailure(error, 'signed_out')) ended();
        setResult({ attempt, error });
      },
    );
    return () => {
      live = false;
    };
  }, [load, attempt, ended]);

  const reload = useCallback(() => setAttempt((a) => a + 1), []);
  const set = useCallback((data: T) => setResult((r) => ({ attempt: r?.attempt ?? 0, data })), []);
  const update = useCallback(
    (change: (now: T) => T) =>
      setResult((r) => (r?.data === undefined ? r : { ...r, data: change(r.data) })),
    [],
  );
  const current = result?.attempt === attempt ? result : null;
  return {
    data: current?.data,
    error: current?.error ?? null,
    loading: current === null,
    reload,
    set,
    update,
  };
}
