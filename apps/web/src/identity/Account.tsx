import type { MeResponse } from '@jobfily/shared';
import { useState } from 'react';
import { ExtensionCard } from '../extension/ExtensionCard';
import { Link } from '../navigation';
import { McpSteps } from '../pages/McpSteps';
import { PATHS } from '../routes';
import { useEndOn401, useSession } from '../session';
import { Loading, Problem } from '../ui/states';
import { formatMoment } from '../shortlist/format';
import { useLoad } from '../ui/use-load';
import { getProfile, patchProfile } from '../welcome/api';
import { notifyLine } from '../welcome/flow';
import {
  type Connection,
  accessLine,
  connectionName,
  expiredLine,
  isAssistant,
} from './connections';
import { deleteAccount, disconnect, getConnections, logOut, logOutEverywhere } from './api';

const listConnections = async (): Promise<Connection[]> => (await getConnections()).connections;

/**
 * The assistants connected over MCP, and the extension: who, since when, whether its sign-in ran out, and Disconnect.
 * An expired one can no longer be used, but it is still a connection until Disconnect removes it.
 */
function Connections({ onRemoved }: { onRemoved: () => void }) {
  const endOn401 = useEndOn401();
  const { data: connections, error, loading, reload } = useLoad(listConnections);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<unknown>(null);

  async function remove(id: string) {
    setBusy(id);
    setFailed(null);
    try {
      await disconnect(id);
      onRemoved();
      reload();
    } catch (e) {
      endOn401(e);
      setFailed(e);
    } finally {
      setBusy(null);
    }
  }

  if (error) return <Problem error={error} onRetry={reload} />;
  if (loading || connections === undefined) return <Loading>Loading your connections…</Loading>;
  if (connections.length === 0)
    return <p className="muted">No assistant or extension is connected to your account.</p>;
  return (
    <section aria-label="Connected assistants and extension">
      <ul className="plain-list connections">
        {connections.map((c) => (
          <li key={c.id} className="connection">
            <span className="break">
              <strong>{connectionName(c)}</strong>
              <span className="muted"> · connected {formatMoment(c.connectedAt)}</span>
              {c.expired && <span className="connection-expired">{expiredLine(c)}</span>}
              {accessLine(c) && <span className="connection-note">{accessLine(c)}</span>}
            </span>
            <button
              type="button"
              disabled={busy !== null}
              aria-busy={busy === c.id}
              onClick={() => void remove(c.id)}
            >
              Disconnect {isAssistant(c) ? (c.clientName ?? 'this app') : 'the extension'}
            </button>
          </li>
        ))}
      </ul>
      {failed !== null && <Problem error={failed} />}
    </section>
  );
}

/**
 * The email you asked for when your field opens, with Stop to take the request back. Nothing shows
 * when you have not asked.
 */
function FieldRequest() {
  const endOn401 = useEndOn401();
  const { data: profile, error, reload, set } = useLoad(getProfile);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const [stopped, setStopped] = useState(false);

  async function stop() {
    setBusy(true);
    setFailed(null);
    try {
      set(await patchProfile({ notifyWhenFieldOpens: false }));
      setStopped(true);
    } catch (e) {
      endOn401(e);
      setFailed(e);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <Problem error={error} onRetry={reload} />;
  const line = profile ? notifyLine(profile) : null;
  if (!line)
    return stopped ? (
      <p role="status" className="muted">
        Stopped. We won&rsquo;t email you about it.
      </p>
    ) : null;
  return (
    <div className="stack">
      <div className="field-request">
        <p>{line}</p>
        <button type="button" disabled={busy} aria-busy={busy} onClick={() => void stop()}>
          Stop
        </button>
      </div>
      {failed !== null && <Problem error={failed} />}
    </div>
  );
}

/** Delete account: the first click asks, the second deletes. */
function DeleteAccount() {
  const { signedOut } = useSession();
  const endOn401 = useEndOn401();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount();
      signedOut({
        label: 'Account deleted',
        text: 'Your account and everything Joblify kept about it are deleted.',
      });
    } catch (e) {
      endOn401(e);
      setError(e);
      setBusy(false);
    }
  }

  if (!asking)
    return (
      <button type="button" className="danger" onClick={() => setAsking(true)}>
        Delete account
      </button>
    );
  return (
    <div className="confirm" role="group" aria-label="Delete account">
      <p>
        This deletes your account, your tracker, your saved filters, your answers, saved answers,
        work history and CV, the jobs you hid, and the connections of every assistant and the
        extension, at once. It cannot be undone.
      </p>
      <div className="actions">
        <button
          type="button"
          className="danger"
          disabled={busy}
          aria-busy={busy}
          onClick={() => void remove()}
        >
          Delete my account for good
        </button>
        <button type="button" disabled={busy} onClick={() => setAsking(false)}>
          Cancel
        </button>
      </div>
      {error !== null && <Problem error={error} />}
    </div>
  );
}

/** Your account: who you are, what is connected to it, and the ways out. */
export function Account({ me }: { me: MeResponse }) {
  const { signedOut } = useSession();
  const endOn401 = useEndOn401();
  const [error, setError] = useState<unknown>(null);
  const [removed, setRemoved] = useState(0);

  async function signOut(everywhere: boolean) {
    setError(null);
    try {
      await (everywhere ? logOutEverywhere() : logOut());
      signedOut();
    } catch (e) {
      endOn401(e);
      setError(e);
    }
  }

  return (
    <div className="stack narrow">
      <header className="page-head">
        <h1>Account</h1>
        <p className="muted break">Signed in as {me.email}</p>
      </header>

      <section className="card stack" aria-labelledby="your-answers">
        <h2 id="your-answers">Your answers</h2>
        <p className="muted">
          Your field, CV, contact lines, work permits and the answers forms ask.
        </p>
        <FieldRequest />
        <ul className="plain-list link-list">
          <li>
            <Link to={`${PATHS.welcome}?step=field`}>Edit your answers</Link>
          </li>
          <li>
            <Link to={PATHS.profile}>Work history and saved answers</Link>
            <span className="muted"> · the jobs, schools and answers forms ask for</span>
          </li>
          <li>
            <Link to={PATHS.hidden}>Jobs you hid</Link>
            <span className="muted"> · bring one back to your shortlist</span>
          </li>
        </ul>
      </section>

      <section className="card stack">
        <h2>Connected assistants and extension</h2>
        <Connections onRemoved={() => setRemoved((n) => n + 1)} />
      </section>

      {/* Asks again after a Disconnect: it may have been the extension's. */}
      <ExtensionCard key={removed} email={me.email} />

      <section className="card stack">
        <h2>Add Joblify to Claude or ChatGPT</h2>
        <McpSteps />
      </section>

      {me.owner && (
        <section className="card stack">
          <h2>Site owner</h2>
          <p>
            <Link to={PATHS.stats}>Site stats</Link>
            <span className="muted">
              {' '}
              · sign-ups, connections, Autofill and the catalog, counts only
            </span>
          </p>
        </section>
      )}

      <section className="card stack">
        <h2>Log out</h2>
        <p className="muted">
          Log out ends this session only: the extension stays connected. Log out everywhere ends
          every session in every browser and disconnects every assistant and the extension.
        </p>
        <div className="actions">
          <button type="button" onClick={() => void signOut(false)}>
            Log out
          </button>
          <button type="button" onClick={() => void signOut(true)}>
            Log out everywhere
          </button>
        </div>
        {error !== null && <Problem error={error} />}
      </section>

      <section className="card stack">
        <h2>Delete your account</h2>
        <DeleteAccount />
      </section>
    </div>
  );
}
