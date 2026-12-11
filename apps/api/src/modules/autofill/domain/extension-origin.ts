import { EXTENSION_ID } from '@jobfily/shared';

const EXTENSION_ORIGIN = `chrome-extension://${EXTENSION_ID}`;

/**
 * Whether a request's Origin may call the extension's routes: the extension's own, or none (Chrome
 * leaves it out of a GET an extension makes to a site it has access to). Every web page sends its own
 * origin, the app's pages included, and is refused.
 */
export const isExtensionOrigin = (origin: unknown): boolean =>
  origin === undefined || origin === EXTENSION_ORIGIN;
