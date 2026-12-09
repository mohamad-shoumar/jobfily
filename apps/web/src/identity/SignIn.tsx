import { type FormEvent, useEffect, useState } from 'react';
import { ApiFailure } from '../http';
import { messageFor } from '../messages';
import { Link } from '../navigation';
import { PATHS } from '../routes';
import { getAuthOptions, GOOGLE_START, requestSignInLink } from './api';
import { signInNotice } from './link';

function sendFailure(error: unknown): string {
  if (error instanceof ApiFailure) {
    if (error.code === 'invalid_email') return 'That does not look like an email address.';
    if (error.kind === 'rate_limited' || error.kind === 'unavailable') return messageFor(error);
  }
  return 'Could not send the link. Please try again.';
}

/** Email field and, when the server offers it, "Continue with Google". No passwords. */
export function SignIn({ heading = 'h2' }: { heading?: 'h1' | 'h2' }) {
  const [email, setEmail] = useState('');
  const [google, setGoogle] = useState(false);
  const [status, setStatus] = useState(() => signInNotice(window.location.search) ?? '');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    getAuthOptions().then(
      (options) => setGoogle(options.google),
      () => setGoogle(false),
    );
  }, []);

  async function send(event: FormEvent) {
    event.preventDefault();
    setSending(true);
    try {
      await requestSignInLink(email);
      setStatus(
        `Check your email: we sent a sign-in link to ${email}. It works once, for 15 minutes.`,
      );
    } catch (error) {
      setStatus(sendFailure(error));
    } finally {
      setSending(false);
    }
  }

  const Heading = heading;
  return (
    <section aria-label="Sign in" className="sign-in">
      <Heading>Sign in or join</Heading>
      <p className="muted">New here? The same steps make your account. No password to remember.</p>
      {google && (
        <>
          <a className="button google-button" href={GOOGLE_START}>
            Continue with Google
          </a>
          <p className="or" aria-hidden="true">
            <span>or</span>
          </p>
        </>
      )}
      <form onSubmit={send} className="sign-in-form">
        <label className="field">
          <span className="field-label">Email</span>
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <button type="submit" className="primary" disabled={sending} aria-busy={sending}>
          Email me a sign-in link
        </button>
      </form>
      <p role="status" aria-label="Sign-in" className="sign-in-status">
        {status}
      </p>
      <p className="small muted">
        What Jobfily keeps about you, and for how long: <Link to={PATHS.privacy}>privacy</Link>.
      </p>
    </section>
  );
}
