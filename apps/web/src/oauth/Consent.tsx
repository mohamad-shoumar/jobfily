import { useCallback, useEffect, useState } from 'react';
import type { ConsentResponse } from '@jobfily/shared';
import { finishConnecting } from '../extension/extension';
import { isFailure, unreachable } from '../http';
import { saveReturnTo } from '../identity/return-to';
import { SignIn } from '../identity/SignIn';
import { Link } from '../navigation';
import { PATHS } from '../routes';
import { type Me, useSession } from '../session';
import { Loading, Problem } from '../ui/states';
import { answerConsent, getConsent } from './api';
import { clientLine, consentError, extensionFinished, framed, isExtension } from './consent-text';

/** The consent page's address (the authorization server sends the browser here). */
export const CONSENT_PATH = PATHS.consent;

/**
 * An assistant, or the Joblify extension, asks to use the account (ADR 014). Signed out: sign in
 * first, then come back here. Signed in: who asks, where the browser goes next, what it may do, and Allow or Deny.
 */
export function Consent({ me }: { me: Me }) {
  const { retry } = useSession();
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  const requestId = params.get('request') ?? '';
  const [view, setView] = useState<ConsentResponse | null | undefined>(undefined);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [sending, setSending] = useState(false);
  const [finished, setFinished] = useState<string | null>(null);

  // The session may have ended since: asked again, the page shows its own sign-in.
  const fail = useCallback(
    (e: unknown) => (isFailure(e, 'signed_out') ? retry() : setFailed(e)),
    [retry],
  );

  useEffect(() => {
    if (error !== null || !me || me === 'failed') return;
    getConsent(requestId).then(setView, fail);
  }, [error, me, requestId, attempt, fail]);

  useEffect(() => {
    if (me === null && error === null)
      saveReturnTo(window.localStorage, `${CONSENT_PATH}${window.location.search}`, new Date());
  }, [me, error]);

  async function answer(choice: 'approve' | 'deny') {
    setSending(true);
    try {
      const next = await answerConsent(requestId, choice);
      if (next === null) setView(null);
      else if (view && isExtension(view))
        setFinished(extensionFinished(await finishConnecting(next)));
      else window.location.assign(next);
    } catch (e) {
      fail(e);
      setSending(false);
    }
  }

  if (framed(window))
    return (
      <section aria-label="Connect an assistant" className="narrow">
        <p role="alert">This page cannot be used inside another site. Open Joblify directly.</p>
      </section>
    );
  if (error !== null)
    return (
      <section aria-label="Connect an assistant" className="stack narrow">
        <h1>Connect an assistant</h1>
        <p role="alert">{consentError(error)}</p>
      </section>
    );
  if (me === undefined) return <Loading>Loading…</Loading>;
  if (me === 'failed') return <Problem error={unreachable()} onRetry={retry} />;
  if (me === null)
    return (
      <section aria-label="Connect an assistant" className="stack narrow">
        <p className="notice">
          An app asks to use your Joblify account. Sign in first; you will come back here.
        </p>
        <SignIn />
      </section>
    );
  if (failed !== null)
    return (
      <Problem
        error={failed}
        onRetry={() => {
          setFailed(null);
          setAttempt((a) => a + 1);
        }}
      />
    );
  if (view === undefined) return <Loading>Loading…</Loading>;
  if (view === null)
    return (
      <section aria-label="Connect an assistant" className="stack narrow">
        <h1>Connect an assistant</h1>
        <p role="alert">
          This request has expired or was already answered. Start again from your assistant, or from
          your account page for the extension.
        </p>
      </section>
    );

  if (finished !== null)
    return (
      <section aria-label="Connect an assistant" className="stack narrow">
        <h1>Joblify extension</h1>
        <p role="status">{finished}</p>
        <p>
          <Link to={PATHS.account}>Your account</Link>
        </p>
      </section>
    );

  const extension = isExtension(view);
  return (
    <section aria-label="Connect an assistant" className="stack narrow card">
      <h1>
        {extension
          ? 'Connect the Joblify extension?'
          : `Connect ${view.client.name ?? 'an app'} to Joblify?`}
      </h1>
      <p className="break">
        <strong>{extension ? 'The Joblify extension in this browser' : clientLine(view)}</strong>{' '}
        asks to use your Joblify account ({me.email}).
      </p>
      <p>It will be able to:</p>
      <ul aria-label="What it can do">
        {view.scopes.map((s) => (
          <li key={s.scope}>{s.description}</li>
        ))}
      </ul>
      {!extension && (
        <p className="break">
          After you choose, you go back to <strong>{view.redirectHost}</strong>.
        </p>
      )}
      {view.loopbackOnly && (
        <p role="note" className="notice notice-warning">
          This app runs on your own computer. Allow it only if you started this connection yourself
          just now: any program on this computer could ask in its name.
        </p>
      )}
      <p>You can disconnect it at any time from your account.</p>
      <div className="actions">
        <button
          type="button"
          className="primary"
          onClick={() => void answer('approve')}
          disabled={sending}
          aria-busy={sending}
        >
          Allow
        </button>
        <button type="button" onClick={() => void answer('deny')} disabled={sending}>
          Deny
        </button>
      </div>
    </section>
  );
}
