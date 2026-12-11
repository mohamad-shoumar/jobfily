import {
  type ExtensionAutofill,
  type ExtensionConnect,
  type ExtensionFinished,
  type ExtensionHello,
  ExtensionRequest,
} from '@jobfily/shared';
import { ORIGIN, openConnection } from './chrome';

const connection = openConnection();

async function answer(
  request: ExtensionRequest,
): Promise<ExtensionHello | ExtensionConnect | ExtensionFinished | ExtensionAutofill> {
  const jobfily = await connection;
  switch (request.type) {
    case 'hello':
      return {
        version: chrome.runtime.getManifest().version,
        connected: await jobfily.connected(),
      };
    case 'connect':
      return { url: await jobfily.begin() };
    case 'finish_connecting':
      return { result: await jobfily.finish(request.url) };
    case 'autofill':
      return { result: 'failed' };
  }
}

// Messages from Jobfily's own pages. The manifest lets no other site send one; the origin is checked
// again because a match pattern with no port allows every port.
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  const request = ExtensionRequest.safeParse(message);
  if (sender.origin !== ORIGIN || !request.success) return;
  answer(request.data).then(reply, () => reply({ error: 'failed' }));
  return true; // The reply comes later.
});
