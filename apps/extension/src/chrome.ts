import { z } from 'zod';
import { JobfilyConnection } from './connection';
import { originOf } from './manifest';

// Zod tries `new Function`, which the extension's CSP blocks and reports; this skips the try.
z.config({ jitless: true });

export const ORIGIN = originOf(chrome.runtime.getManifest());

/**
 * The connection on this browser's storage, for the service worker and the options page. Tokens are
 * in storage.local, which every content script can read unless it is closed to them: they run inside
 * the job sites' processes. (storage.session is where a content script may leave a note.)
 */
export async function openConnection(): Promise<JobfilyConnection> {
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
  return new JobfilyConnection(ORIGIN, chrome.storage.local, fetch, Date.now);
}
