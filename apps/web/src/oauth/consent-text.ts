import {
  type ConsentResponse,
  EXTENSION_REDIRECT_URI,
  type ExtensionFinished,
} from '@jobfily/shared';

/** Who is asking, in the words the consent page uses: how sure Jobfily is of the name matters. */
export function clientLine(view: ConsentResponse): string {
  const { client } = view;
  if (client.kind === 'metadata_document' && client.name && client.domain)
    return `${client.name} (details checked at ${client.domain})`;
  if (client.name)
    return `"${client.name}" (a name the app gave itself; Jobfily has not checked it)`;
  return 'An app that gave no name';
}

/**
 * Whether the answer goes to the Jobfily extension in this browser. The page hands it over itself, in
 * a message only that extension can get, so the page may call it by name whatever the client said.
 */
export const isExtension = (view: ConsentResponse): boolean =>
  view.redirectUri === EXTENSION_REDIRECT_URI;

const FINISHED: Record<ExtensionFinished['result'] | 'absent', string> = {
  connected: 'The Jobfily extension is connected. You can close this tab.',
  denied: 'The Jobfily extension was not connected.',
  not_asked:
    'The Jobfily extension in this browser did not ask for this, so nothing was connected. Start again from your account page.',
  failed: 'The Jobfily extension could not finish connecting. Start again from your account page.',
  absent:
    'The Jobfily extension did not answer. Check that it is installed and switched on in this browser, then start again from your account page.',
};

/** What the page says once the extension has the user's answer. */
export const extensionFinished = (result: ExtensionFinished['result'] | 'absent'): string =>
  FINISHED[result];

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
