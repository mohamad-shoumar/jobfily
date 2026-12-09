import { type FormEvent, useEffect, useRef, useState } from 'react';
import { ApiFailure } from '../http';
import { messageFor } from '../messages';
import { Link } from '../navigation';
import { PATHS } from '../routes';
import { getAuthOptions, GOOGLE_START, requestSignInLink } from './api';
import { inboxFor, signInNotice } from './link';

function sendFailure(error: unknown): string {
  if (error instanceof ApiFailure) {
    if (error.code === 'invalid_email') return 'That does not look like an email address.';
    if (error.kind === 'rate_limited' || error.kind === 'unavailable') return messageFor(error);
  }
  return 'Could not send the link. Please try again.';
}

function GoogleMark() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path
        fill="#4285F4"
        d="M22.6 12.3c0-.8-.1-1.5-.2-2.2H12v4.2h6a5.1 5.1 0 0 1-2.2 3.4v2.8h3.6c2.1-1.9 3.2-4.8 3.2-8.2z"
      />
      <path
        fill="#34A853"
        d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.9A11 11 0 0 0 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.7 14c-.2-.7-.4-1.3-.4-2s.1-1.4.4-2V7.1H2a11 11 0 0 0 0 9.8L5.7 14z"
      />
      <path
        fill="#EA4335"
        d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2 7.1L5.7 10C6.6 7.4 9.1 5.4 12 5.4z"
      />
    </svg>
  );
}

function MailMark() {
  return (
    <svg
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </svg>
  );
}

/** Seconds before "send it again" works, so a double press does not send two links. */
const RESEND_AFTER = 30;

/**
 * "Continue with Google" when the server offers it, and an email link. No passwords: the same
 * steps sign you in or make your account. Once a link is sent, the card says where it went.
 */
export function SignIn({ heading = 'h2' }: { heading?: 'h1' | 'h2' }) {
  const [email, setEmail] = useState('');
  const [google, setGoogle] = useState(false);
  const [problem, setProblem] = useState(() => signInNotice(window.location.search) ?? '');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [wait, setWait] = useState(0);
  const sentHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    getAuthOptions().then(
      (options) => setGoogle(options.google),
      () => setGoogle(false),
    );
  }, []);

  useEffect(() => {
    if (wait <= 0) return;
    const timer = window.setTimeout(() => setWait((w) => w - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [wait]);

  useEffect(() => {
    if (sentTo) sentHeading.current?.focus();
  }, [sentTo]);

  async function send(to: string) {
    setSending(true);
    setProblem('');
    try {
      await requestSignInLink(to);
      setSentTo(to);
      setWait(RESEND_AFTER);
    } catch (error) {
      setProblem(sendFailure(error));
    } finally {
      setSending(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    void send(email.trim());
  }

  const Heading = heading;
  const inbox = sentTo ? inboxFor(sentTo) : null;

  return (
    <section aria-label="Sign in" className="sign-in card-raised">
      {sentTo ? (
        <div role="status" aria-label="Sign-in" className="sign-in-sent">
          <span className="sent-mark">
            <MailMark />
          </span>
          <Heading ref={sentHeading} tabIndex={-1}>
            Check your email
          </Heading>
          <p>
            We sent a sign-in link to
            <br />
            <strong>{sentTo}</strong>
          </p>
          {inbox && (
            <a
              className="button primary wide"
              href={inbox.url}
              target="_blank"
              rel="noreferrer noopener"
            >
              Open {inbox.name}
            </a>
          )}
          <p className="small muted">
            It works once, for 15 minutes. Not there? Check spam, or{' '}
            <button
              type="button"
              className="link-button"
              disabled={sending || wait > 0}
              onClick={() => void send(sentTo)}
            >
              {wait > 0 ? `send it again in ${wait}s` : 'send it again'}
            </button>
            .
          </p>
          {problem && <p className="sign-in-problem">{problem}</p>}
          <button
            type="button"
            className="link-button strong"
            onClick={() => {
              setSentTo(null);
              setProblem('');
            }}
          >
            Use a different email
          </button>
        </div>
      ) : (
        <>
          <Heading className="visually-hidden">Sign in or join</Heading>
          {google && (
            <>
              <a className="button wide google-button" href={GOOGLE_START}>
                <GoogleMark />
                Continue with Google
              </a>
              <p className="or" aria-hidden="true">
                <span>or</span>
              </p>
            </>
          )}
          <form onSubmit={submit} className="sign-in-form">
            <label className="field">
              <span className="visually-hidden">Email</span>
              <input
                type="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button
              type="submit"
              className="primary wide accent"
              disabled={sending}
              aria-busy={sending}
            >
              Continue with email
            </button>
          </form>
          <p role="status" aria-label="Sign-in" className="sign-in-problem">
            {problem}
          </p>
          <p className="small muted center">
            By continuing you agree to the <Link to={PATHS.privacy}>privacy notice</Link>.
          </p>
        </>
      )}
    </section>
  );
}
