const LINK_TOKEN = /^[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}$/;

/**
 * The token of an email link, from the page's fragment ("#token=..."). The fragment never reaches a
 * server, so the token is not in any access log or Referer header.
 */
export function tokenFromHash(hash: string): string | null {
  const token = new URLSearchParams(hash.replace(/^#/, '')).get('token');
  return token !== null && LINK_TOKEN.test(token) ? token : null;
}

/** A notice for the sign-in page, from the query string the api's Google callback redirected with. */
export function signInNotice(search: string): string | null {
  return new URLSearchParams(search).get('sign_in') === 'failed'
    ? 'Google sign-in did not finish. Please try again.'
    : null;
}

const INBOXES: readonly { domains: readonly string[]; name: string; url: string }[] = [
  { domains: ['gmail.com', 'googlemail.com'], name: 'Gmail', url: 'https://mail.google.com/' },
  {
    domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'],
    name: 'Outlook',
    url: 'https://outlook.live.com/mail/',
  },
  { domains: ['yahoo.com', 'ymail.com'], name: 'Yahoo Mail', url: 'https://mail.yahoo.com/' },
  {
    domains: ['icloud.com', 'me.com', 'mac.com'],
    name: 'iCloud Mail',
    url: 'https://www.icloud.com/mail',
  },
  {
    domains: ['proton.me', 'protonmail.com', 'pm.me'],
    name: 'Proton Mail',
    url: 'https://mail.proton.me/',
  },
];

/** The web inbox of a well-known email provider, for an "Open Gmail" button; null for any other. */
export function inboxFor(email: string): { name: string; url: string } | null {
  const domain = email.trim().toLowerCase().split('@').pop() ?? '';
  const inbox = INBOXES.find((i) => i.domains.includes(domain));
  return inbox ? { name: inbox.name, url: inbox.url } : null;
}
