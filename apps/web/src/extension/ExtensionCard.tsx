import type { ExtensionHello } from '@jobfily/shared';
import { useEffect, useState } from 'react';
import { findExtension } from './extension';
import { CONNECT_FAILED, useConnect } from './use-connect';

/** The Jobfily extension in this browser, and Connect; nothing shows in a browser without it. */
export function ExtensionCard() {
  const [found, setFound] = useState<ExtensionHello | null>(null);
  const { connect, busy, failed } = useConnect();

  useEffect(() => {
    let live = true;
    void findExtension().then((extension) => live && setFound(extension));
    return () => {
      live = false;
    };
  }, []);

  if (found === null) return null;
  return (
    <section className="card stack" aria-labelledby="extension">
      <h2 id="extension">Browser extension</h2>
      <p className="muted">
        The Jobfily extension is in this browser
        {found.connected ? ' and connected to your account.' : ', but not connected yet.'}
      </p>
      {!found.connected && (
        <div className="actions">
          <button type="button" disabled={busy} aria-busy={busy} onClick={connect}>
            Connect the extension
          </button>
        </div>
      )}
      {failed && <p role="alert">{CONNECT_FAILED}</p>}
    </section>
  );
}
