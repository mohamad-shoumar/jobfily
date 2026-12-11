import type { ConsentResponse } from '@jobfily/shared';

/** Who is asking, in the words the consent page uses: how sure Jobfily is of the name matters. */
export function clientLine(view: ConsentResponse): string {
  const { client } = view;
  if (client.kind === 'metadata_document' && client.name && client.domain)
    return `${client.name} (details checked at ${client.domain})`;
  if (client.name)
    return `"${client.name}" (a name the app gave itself; Jobfily has not checked it)`;
  return 'An app that gave no name';
}

const ERRORS: Record<string, string> = {
  client: 'The app asking is unknown, or its details could not be checked.',
  redirect_uri: 'The app asked to send you to an address it did not register.',
};

/**
 * Why a request was stopped before the consent page. The address says only a fixed reason, never
 * text, so no one can put their own words on this page.
 */
export function consentError(reason: string): string {
  return `This connection request cannot be used. ${Object.hasOwn(ERRORS, reason) ? ERRORS[reason] : 'It is not valid.'} Start again from your assistant.`;
}

/**
 * Whether the page is inside another page's frame. The consent page then never offers Allow, so no
 * other site can trick a click on it (clickjacking); the web server should also send
 * `Content-Security-Policy: frame-ancestors 'none'`.
 */
export function framed(win: Window): boolean {
  return win.top !== win.self;
}
