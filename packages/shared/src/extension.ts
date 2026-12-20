import { z } from 'zod';

/**
 * The Joblify Chrome extension (apps/extension) and the web app: the extension's id, and the messages
 * a Joblify page sends it with chrome.runtime.sendMessage. Chrome lets only pages of the app's own
 * origin send them (externally_connectable in the extension's manifest).
 */

/**
 * The id of a copy built from source: Chrome works it out from the manifest's public key, so it is the
 * same in every browser. A copy from the Chrome Web Store has the id the store gave it, which a deploy
 * sets in VITE_EXTENSION_STORE_ID.
 */
export const EXTENSION_ID = 'ambbmgaelfflkehmgbgofmabieieogfj';

/** Whether a value has the shape of a Chrome extension id: 32 letters from a to p. */
export const isExtensionId = (value: string): boolean => /^[a-p]{32}$/.test(value);

/**
 * Where the extension asks for its OAuth code (ADR 014). No page is ever opened there: the consent
 * page hands the address to the extension in a message, so the code is never in a tab's address,
 * where other extensions could read it.
 */
export const EXTENSION_REDIRECT_URI = `https://${EXTENSION_ID}.chromiumapp.org/connected`;

/**
 * The port a page opens (chrome.runtime.connect) to hear that the api knows more about a fill. The
 * message says nothing else: the page reads the api. Chrome ends the port when it stops the extension.
 */
export const EXTENSION_NEWS = 'news';

const email = z.string().min(1).max(320);

/** What a page may ask the extension. */
export const ExtensionRequest = z.discriminatedUnion('type', [
  /** Are you installed? */
  z.object({ type: z.literal('hello') }),
  /** Are you connected to this account, the one signed in on the page? */
  z.object({ type: z.literal('account'), email }),
  /** Start connecting: where should this tab go? */
  z.object({ type: z.literal('connect') }),
  /** The user answered on the consent page; this is the address the answer was for. */
  z.object({ type: z.literal('finish_connecting'), url: z.string().max(4000) }),
  /** Open this job's application form in a new tab and fill it, for the account signed in on the page. */
  z.object({ type: z.literal('autofill'), jobId: z.string().min(1).max(20), email }),
]);
export type ExtensionRequest = z.infer<typeof ExtensionRequest>;

export const ExtensionHello = z.object({ version: z.string() });
export type ExtensionHello = z.infer<typeof ExtensionHello>;

/** Only yes or no: which other account it is connected to is not the page's to know. */
export const ExtensionAccount = z.object({ connected: z.boolean() });
export type ExtensionAccount = z.infer<typeof ExtensionAccount>;

export const ExtensionConnect = z.object({ url: z.string() });
export type ExtensionConnect = z.infer<typeof ExtensionConnect>;

/**
 * How connecting ended. not_asked: the extension is not waiting for this answer (it did not start
 * the request, or it was too long ago). failed: the code could not be traded for a token.
 */
export const ExtensionFinished = z.object({
  result: z.enum(['connected', 'denied', 'not_asked', 'failed']),
});
export type ExtensionFinished = z.infer<typeof ExtensionFinished>;

/**
 * The answer to `autofill`, given before the form opens; how the fill goes is on the job's card
 * (AutofillRun). not_connected: to no account, or to another one than the page's.
 * already_filling: this job's form is being filled now.
 */
export const ExtensionAutofill = z.object({
  result: z.enum(['started', 'already_filling', 'not_connected', 'failed']),
});
export type ExtensionAutofill = z.infer<typeof ExtensionAutofill>;
