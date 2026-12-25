import { z } from 'zod';
import { ConfigError } from '../../../config/config.js';
import { parseOwnerEmails } from '../domain/owners.js';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const DEV_APP_ORIGIN = 'http://localhost:5173';

/** "sign-in@jobfily.example", or a display name and the address in angle brackets; one line. */
const ADDRESS = '[^\\s@<>"]+@[^\\s@<>"]+\\.[^\\s@<>"]+';
const MAIL_FROM = new RegExp(`^(?:${ADDRESS}|(?:"[^"\\r\\n]+"|[^"<>\\r\\n]+) <${ADDRESS}>)$`);

const blankIsUnset = (value: unknown) => (value === '' ? undefined : value);

const Schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    // The web app's address, where users browse. Email links and Google's redirect point here, and
    // a state-changing request must come from this origin (the CSRF check).
    PUBLIC_BASE_URL: z.string().optional(),
    // How sign-in emails are sent. 'log' writes the link to the api log, outside production only;
    // 'resend' sends it through Resend's HTTP API, with RESEND_API_KEY from MAIL_FROM.
    MAIL_SENDER: z.enum(['log', 'resend']).optional(),
    RESEND_API_KEY: z.string().optional(),
    MAIL_FROM: z.string().optional(),
    // Empty is the same as not set: a host that asks for every value at setup may leave them blank.
    GOOGLE_CLIENT_ID: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    GOOGLE_CLIENT_SECRET: z.preprocess(blankIsUnset, z.string().min(1).optional()),
    // Who may see the site stats (GET /owner/stats): addresses separated by commas. Unset: nobody.
    OWNER_EMAILS: z.string().optional(),
  })
  .superRefine((env, ctx) => {
    const production = env.NODE_ENV === 'production';
    const issue = (path: string, message: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message });

    if (env.PUBLIC_BASE_URL === undefined) {
      if (production) issue('PUBLIC_BASE_URL', 'required in production');
    } else if (!appOrigin(env.PUBLIC_BASE_URL, production)) {
      issue(
        'PUBLIC_BASE_URL',
        'must be an https origin (http only on localhost, outside production)',
      );
    }
    // The log sender is for development: production must send real emails, so it refuses to start
    // without a real sender.
    if (production && env.MAIL_SENDER !== 'resend')
      issue(
        'MAIL_SENDER',
        env.MAIL_SENDER === undefined ? 'required in production' : 'not for production',
      );
    if (env.MAIL_SENDER === 'resend') {
      if (!env.RESEND_API_KEY) issue('RESEND_API_KEY', 'required with MAIL_SENDER=resend');
      if (!env.MAIL_FROM) issue('MAIL_FROM', 'required with MAIL_SENDER=resend');
      else if (!MAIL_FROM.test(env.MAIL_FROM))
        issue('MAIL_FROM', 'must be an address, or a name and <address>');
    }

    if (env.GOOGLE_CLIENT_ID !== undefined && env.GOOGLE_CLIENT_SECRET === undefined)
      issue('GOOGLE_CLIENT_SECRET', 'required with GOOGLE_CLIENT_ID');
    if (env.GOOGLE_CLIENT_SECRET !== undefined && env.GOOGLE_CLIENT_ID === undefined)
      issue('GOOGLE_CLIENT_ID', 'required with GOOGLE_CLIENT_SECRET');
    if (parseOwnerEmails(env.OWNER_EMAILS) === null)
      issue('OWNER_EMAILS', 'must be email addresses separated by commas');
  });

/** The origin of PUBLIC_BASE_URL, or null when it is not one the app may use. */
function appOrigin(value: string, production: boolean): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') return null;
  if (url.protocol === 'https:') return url.origin;
  if (url.protocol === 'http:' && !production && LOCAL_HOSTS.has(url.hostname)) return url.origin;
  return null;
}

export interface IdentityConfig {
  /** PUBLIC_BASE_URL as an origin, e.g. "https://app.example.com". */
  appOrigin: string;
  /** Secure cookies (and the __Host- prefix) whenever the app is served over https. */
  secureCookies: boolean;
  /** How sign-in links are sent: logged (development), or through Resend with its key and sender. */
  mailSender: { kind: 'log' } | { kind: 'resend'; apiKey: string; from: string };
  /** Google sign-in is on when both its settings are given. */
  google: { clientId: string; clientSecret: string } | null;
  /** The site owners' emails (OWNER_EMAILS), as users.email stores them; empty: nobody. */
  owners: string[];
}

/**
 * Sign-in settings, read and checked at start next to `loadConfig`. Errors name the variables, never
 * their values. Only the api reads them; the worker does not sign anyone in.
 */
export function loadIdentityConfig(env: Record<string, string | undefined>): IdentityConfig {
  const parsed = Schema.safeParse(env);
  if (!parsed.success) {
    const names = [...new Set(parsed.error.issues.map((issue) => String(issue.path[0])))].sort();
    throw new ConfigError(names);
  }
  const data = parsed.data;
  const origin = appOrigin(data.PUBLIC_BASE_URL ?? DEV_APP_ORIGIN, false)!;
  return {
    appOrigin: origin,
    secureCookies: origin.startsWith('https:'),
    mailSender:
      data.MAIL_SENDER === 'resend'
        ? { kind: 'resend', apiKey: data.RESEND_API_KEY!, from: data.MAIL_FROM! }
        : { kind: 'log' },
    google:
      data.GOOGLE_CLIENT_ID && data.GOOGLE_CLIENT_SECRET
        ? { clientId: data.GOOGLE_CLIENT_ID, clientSecret: data.GOOGLE_CLIENT_SECRET }
        : null,
    owners: parseOwnerEmails(data.OWNER_EMAILS)!,
  };
}
