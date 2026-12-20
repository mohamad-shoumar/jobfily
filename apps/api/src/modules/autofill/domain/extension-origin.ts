import { EXTENSION_ID } from '@jobfily/shared';

/**
 * Whether a request's Origin may call the extension's routes: the extension's own, or none (Chrome
 * leaves it out of a GET an extension makes to a site it has access to). The extension's own is that
 * of a copy built from source (EXTENSION_ID) or, once it is published, of the store's copy
 * (`storeId`). Every web page sends its own origin, the app's pages included, and is refused.
 */
export function isExtensionOrigin(origin: unknown, storeId: string | null): boolean {
  if (origin === undefined) return true;
  const ids = storeId === null ? [EXTENSION_ID] : [EXTENSION_ID, storeId];
  return ids.some((id) => origin === `chrome-extension://${id}`);
}
