import { type FormEvent, useEffect, useState } from 'react';
import { ApiError, getAuthOptions, GOOGLE_START, requestSignInLink } from './api';
import { signInNotice } from './link';

/** Email field and, when the server offers it, "Continue with Google". No passwords. */
export function SignIn() {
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
      setStatus(
        error instanceof ApiError && error.code === 'rate_limited'
          ? 'Too many links asked for. Please wait a few minutes and try again.'
          : error instanceof ApiError && error.code === 'invalid_email'
            ? 'That does not look like an email address.'
            : 'Could not send the link. Please try again.',
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-label="Sign in">
      <h2>Sign in</h2>
      <form onSubmit={send}>
        <label>
          Email{' '}
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>{' '}
        <button type="submit" disabled={sending}>
          Email me a sign-in link
        </button>
      </form>
      {google && (
        <p>
          <a href={GOOGLE_START}>Continue with Google</a>
        </p>
      )}
      <p role="status" aria-label="Sign-in">
        {status}
      </p>
    </section>
  );
}
