import { useCallback, useEffect, useState } from 'react';
import type { ConnectionsResponse, MeResponse } from '@jobfily/shared';
import { disconnect, getConnections, logOut, logOutEverywhere } from './api';

type Connection = ConnectionsResponse['connections'][number];

/** The signed-in shell: who you are, the assistants you connected, and the ways out. */
export function Account({ me, onSignedOut }: { me: MeResponse; onSignedOut: () => void }) {
  const [error, setError] = useState('');
  const [connections, setConnections] = useState<Connection[] | null>(null);

  const load = useCallback(() => {
    getConnections().then(
      (r) => setConnections(r.connections),
      () => setConnections(null),
    );
  }, []);
  useEffect(load, [load]);

  async function signOut(everywhere: boolean) {
    try {
      await (everywhere ? logOutEverywhere() : logOut());
      onSignedOut();
    } catch {
      setError('Could not log out. Please try again.');
    }
  }

  async function remove(id: string) {
    try {
      await disconnect(id);
      load();
    } catch {
      setError('Could not disconnect it. Please try again.');
    }
  }

  return (
    <section aria-label="Account">
      <p>Signed in as {me.email}</p>
      <button type="button" onClick={() => signOut(false)}>
        Log out
      </button>{' '}
      <button type="button" onClick={() => signOut(true)}>
        Log out everywhere
      </button>
      {connections && connections.length > 0 && (
        <section aria-label="Connected assistants">
          <h2>Connected assistants</h2>
          <ul>
            {connections.map((c) => (
              <li key={c.id}>
                {c.clientName ?? 'An app that gave no name'}, connected{' '}
                {new Date(c.connectedAt).toLocaleDateString()}{' '}
                <button type="button" onClick={() => remove(c.id)}>
                  Disconnect {c.clientName ?? 'this app'}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
