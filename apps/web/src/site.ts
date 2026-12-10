/**
 * Facts about this deployment that the pages show. They are build-time values: set the VITE_*
 * variables when the web app is built (docs/deploy.md, docs/deploy-render.md). Until they are set,
 * the pages say they are not filled in, use the placeholder contact address, and link no source code.
 */

/** The build-time values this module reads; each may be missing or empty. */
export interface SiteEnv {
  VITE_HOSTING?: string;
  VITE_MAIL_PROVIDER?: string;
  VITE_PRIVACY_CONTACT?: string;
  VITE_SOURCE_CODE_URL?: string;
}

export interface SiteFacts {
  /** Where Jobfily's servers and database run: the hosting provider and region. */
  hosting: string | null;
  /** Who sends the sign-in emails. */
  mailProvider: string | null;
  /** Where to write about privacy and account questions. */
  privacyContact: string;
  /** The source code's https address, or null to show no source code link. */
  sourceCodeUrl: string | null;
}

const PLACEHOLDER_CONTACT = 'privacy@jobfily.example';
const EMAIL = /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/;

/** A value that is set and not blank, trimmed; otherwise null. */
function given(value: string | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function httpsUrl(value: string | null): string | null {
  if (value === null) return null;
  try {
    return new URL(value).protocol === 'https:' ? value : null;
  } catch {
    return null;
  }
}

/** The facts from build-time values, with the placeholders for any not set. */
export function siteFacts(env: SiteEnv): SiteFacts {
  const contact = given(env.VITE_PRIVACY_CONTACT);
  return {
    hosting: given(env.VITE_HOSTING),
    mailProvider: given(env.VITE_MAIL_PROVIDER),
    privacyContact: contact !== null && EMAIL.test(contact) ? contact : PLACEHOLDER_CONTACT,
    sourceCodeUrl: httpsUrl(given(env.VITE_SOURCE_CODE_URL)),
  };
}

const facts = siteFacts(import.meta.env);

export const HOSTING = facts.hosting;
export const MAIL_PROVIDER = facts.mailProvider;
export const PRIVACY_CONTACT = facts.privacyContact;
export const SOURCE_CODE_URL = facts.sourceCodeUrl;
