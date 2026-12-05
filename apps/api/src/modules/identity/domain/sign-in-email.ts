/** A sign-in email, ready to send: plain text and a simple HTML body, no images and no tracking. */
export interface SignInEmail {
  subject: string;
  text: string;
  html: string;
}

/** Escapes text for HTML, in element text and in a double-quoted attribute. */
export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** "2026-12-05 14:05 UTC": the expiry to the minute, in UTC, the same for every reader. */
function utcMinute(at: Date): string {
  return `${at.toISOString().slice(0, 16).replace('T', ' ')} UTC`;
}

/**
 * The email that carries a sign-in link (ADR 009): the link, how long it works, and that someone who
 * did not ask for it can ignore it. Nothing is loaded from outside the email.
 */
export function signInEmail(input: {
  link: string;
  expiresAt: Date;
  validMinutes: number;
}): SignInEmail {
  const minutes = `${input.validMinutes} minute${input.validMinutes === 1 ? '' : 's'}`;
  const valid = `It works once, for ${minutes} (until ${utcMinute(input.expiresAt)}).`;
  const intro = 'Sign in to Jobfily with this link:';
  const ignore =
    "If you didn't ask for this, ignore this email. No one can sign in without the link.";
  const link = escapeHtml(input.link);
  return {
    subject: 'Your Jobfily sign-in link',
    text: [intro, '', input.link, '', valid, '', ignore, ''].join('\n'),
    html: [
      '<!doctype html>',
      '<html><body>',
      `<p>${intro}</p>`,
      `<p><a href="${link}">Sign in to Jobfily</a></p>`,
      `<p>${link}</p>`,
      `<p>${valid}</p>`,
      `<p>${escapeHtml(ignore)}</p>`,
      '</body></html>',
      '',
    ].join('\n'),
  };
}
