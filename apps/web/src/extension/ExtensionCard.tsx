import { useEffect, useState } from 'react';
import { isConnectedTo } from './extension';
import { CONNECT_FAILED, useConnect } from './use-connect';

/** The Joblify extension in this browser, and Connect; nothing shows in a browser without it. */
export function ExtensionCard({ email }: { email: string }) {
  const [connected, setConnected] = useState<boolean | null>(null);
  const { connect, busy, failed } = useConnect();

  useEffect(() => {
    let live = true;
    void isConnectedTo(email).then((yes) => live && setConnected(yes));
    return () => {
      live = false;
    };
  }, [email]);

  if (connected === null) return null;
  return (
    <section className="card stack" aria-labelledby="extension">
      <h2 id="extension">Browser extension</h2>
      <p className="muted">
        The Joblify extension is in this browser
        {connected ? ' and connected to your account.' : ', but not connected to your account.'}
      </p>
      {!connected && (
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
