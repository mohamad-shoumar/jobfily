import { z } from 'zod';

/**
 * The Jobfily Chrome extension (apps/extension) and the web app: the extension's id, and the messages
 * a Jobfily page sends it with chrome.runtime.sendMessage. Chrome lets only pages of the app's own
 * origin send them (externally_connectable in the extension's manifest).
 */

/** Chrome works the id out from the manifest's public key, so it is the same in every browser. */
export const EXTENSION_ID = 'ambbmgaelfflkehmgbgofmabieieogfj';

/**
 * Where the extension asks for its OAuth code (ADR 014). No page is ever opened there: the consent
 * page hands the address to the extension in a message, so the code is never in a tab's address,
 * where other extensions could read it.
 */
export const EXTENSION_REDIRECT_URI = `https://${EXTENSION_ID}.chromiumapp.org/connected`;

/** What a page may ask the extension. */
export const ExtensionRequest = z.discriminatedUnion('type', [
  /** Are you installed, and connected to an account? */
  z.object({ type: z.literal('hello') }),
  /** Start connecting: where should this tab go? */
  z.object({ type: z.literal('connect') }),
  /** The user answered on the consent page; this is the address the answer was for. */
  z.object({ type: z.literal('finish_connecting'), url: z.string().max(4000) }),
]);
export type ExtensionRequest = z.infer<typeof ExtensionRequest>;

export const ExtensionHello = z.object({ version: z.string(), connected: z.boolean() });
export type ExtensionHello = z.infer<typeof ExtensionHello>;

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
