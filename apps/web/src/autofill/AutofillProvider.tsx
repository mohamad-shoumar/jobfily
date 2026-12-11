import type { MeResponse } from '@jobfily/shared';
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import { findExtension, onExtensionNews, startAutofill } from '../extension/extension';
import { useEndOn401 } from '../session';
import { getApplications } from '../tracker/api';
import { Fills, type Shown } from './fills';
import { InstallDialog } from './InstallDialog';

const Context = createContext<Fills | null>(null);

export function useFills(): Fills {
  const fills = useContext(Context);
  if (!fills) throw new Error('useFills outside AutofillProvider');
  return fills;
}

export function useShownFills(): Shown {
  const fills = useFills();
  return useSyncExternalStore(fills.subscribe, fills.get);
}

/**
 * The last change of a fill, for screen readers. The page has one, and so has an open drawer: what is
 * behind a modal dialog is not read out.
 */
export function AutofillSaid() {
  const { said } = useShownFills();
  const [old] = useState(said);
  return (
    <p role="status" aria-label="Autofill" className="visually-hidden">
      {said !== old && said}
    </p>
  );
}

function Dialog() {
  const fills = useFills();
  const { installing } = useShownFills();
  return <InstallDialog open={installing} onClose={() => fills.closeInstall()} />;
}

/** Autofill on the pages inside: the extension in this browser, and the fills it is asked for. */
export function AutofillProvider({ me, children }: { me: MeResponse; children: ReactNode }) {
  const endOn401 = useEndOn401();
  const [fills] = useState(
    () =>
      new Fills({
        hello: findExtension,
        fill: (jobId) => startAutofill(jobId, me.email),
        onNews: onExtensionNews,
        cards: getApplications,
        visible: () => document.visibilityState === 'visible',
        failed: endOn401,
      }),
  );
  useEffect(() => {
    const looked = () => fills.looked();
    const stop = fills.watch();
    window.addEventListener('focus', looked);
    document.addEventListener('visibilitychange', looked);
    return () => {
      stop();
      window.removeEventListener('focus', looked);
      document.removeEventListener('visibilitychange', looked);
    };
  }, [fills]);
  return (
    <Context.Provider value={fills}>
      {children}
      <AutofillSaid />
      <Dialog />
    </Context.Provider>
  );
}
