import { useEffect, useState } from 'react';
import type { ConsentResponse, MeResponse } from '@jobfily/shared';
import { SignIn } from '../identity/SignIn';
import { answerConsent, getConsent } from './api';
import { clientLine, consentError, framed } from './consent-text';
import { saveReturnTo } from './return-to';

/** The consent page's address (the authorization server sends the browser here). */
export const CONSENT_PATH = '/oauth/consent';

/**
 * An assistant asks to use the account (ADR 014). Signed out: sign in first, then come back here.
 * Signed in: who asks, where the browser goes next, what it may do, and Allow or Deny.
 */
export function Consent({ me }: { me: MeResponse | null | undefined }) {
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  const requestId = params.get('request') ?? '';
  const [view, setView] = useState<ConsentResponse | null | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    if (error !== null || !me) return;
    getConsent(requestId).then(setView, () => setFailed(true));
  }, [error, me, requestId]);

  useEffect(() => {
    if (me === null && error === null)
      saveReturnTo(window.localStorage, `${CONSENT_PATH}${window.location.search}`, new Date());
  }, [me, error]);

  async function answer(choice: 'approve' | 'deny') {
    setSending(true);
    try {
      const next = await answerConsent(requestId, choice);
      if (next === null) setView(null);
      else window.location.assign(next);
    } catch {
      setFailed(true);
      setSending(false);
    }
  }

  if (framed(window))
    return (
      <section aria-label="Connect an assistant">
        <p role="alert">This page cannot be used inside another site. Open Jobfily directly.</p>
      </section>
    );
  if (error !== null)
    return (
      <section aria-label="Connect an assistant">
        <p role="alert">{consentError(error)}</p>
      </section>
    );
  if (me === undefined) return null;
  if (me === null)
    return (
      <section aria-label="Connect an assistant">
        <p>
          An assistant asks to use your Jobfily account. Sign in first; you will come back here.
        </p>
        <SignIn />
      </section>
    );
  if (failed) return <p role="alert">Something went wrong. Please try again.</p>;
  if (view === undefined) return <p>Loading…</p>;
  if (view === null)
    return (
      <section aria-label="Connect an assistant">
        <p role="alert">
          This request has expired or was already answered. Start again from your assistant.
        </p>
      </section>
    );

  return (
    <section aria-label="Connect an assistant">
      <h2>Connect {view.client.name ?? 'an app'} to Jobfily?</h2>
      <p>
        <strong>{clientLine(view)}</strong> asks to use your Jobfily account ({me.email}).
      </p>
      <p>It will be able to:</p>
      <ul aria-label="What it can do">
        {view.scopes.map((s) => (
          <li key={s.scope}>{s.description}</li>
        ))}
      </ul>
      <p>
        After you choose, you go back to <strong>{view.redirectHost}</strong>.
      </p>
      {view.loopbackOnly && (
        <p role="note">
          This app runs on your own computer. Allow it only if you started this connection yourself
          just now: any program on this computer could ask in its name.
        </p>
      )}
      <p>You can disconnect it at any time from your account.</p>
      <button type="button" onClick={() => answer('approve')} disabled={sending}>
        Allow
      </button>{' '}
      <button type="button" onClick={() => answer('deny')} disabled={sending}>
        Deny
      </button>
    </section>
  );
}
