import type { ExtensionHello } from '@jobfily/shared';
import { useEffect, useState } from 'react';
import { findExtension, startConnecting } from './extension';

/** The Jobfily extension in this browser, and Connect; nothing shows in a browser without it. */
export function ExtensionCard() {
  const [found, setFound] = useState<ExtensionHello | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let live = true;
    void findExtension().then((extension) => live && setFound(extension));
    return () => {
      live = false;
    };
  }, []);

  async function connect() {
    setBusy(true);
    setFailed(false);
    const url = await startConnecting();
    if (url !== null) return window.location.assign(url);
    setFailed(true);
    setBusy(false);
  }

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
          <button type="button" disabled={busy} aria-busy={busy} onClick={() => void connect()}>
            Connect the extension
          </button>
        </div>
      )}
      {failed && <p role="alert">The extension could not start connecting. Try again.</p>}
    </section>
  );
}
