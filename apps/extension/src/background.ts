import {
  EXTENSION_NEWS,
  type ExtensionAccount,
  type ExtensionAutofill,
  type ExtensionConnect,
  type ExtensionFinished,
  type ExtensionHello,
  ExtensionRequest,
} from '@jobfily/shared';
import { JoblifyApi } from './api';
import { ORIGIN, openConnection } from './chrome';
import { CONNECTION } from './connection';
import { chromeBrowser, listens } from './fill/browser';
import { type Beside, Fills } from './fill/fills';
import { ToWorker } from './fill/messages';
import { NOTE } from './fill/keys';
import { Runs } from './fill/runs';
import { Note } from './fill/stored';
import { sessionStore } from './page/store';
import { formAddress } from './sites/index';

const connection = openConnection();
// The form's page keeps its notes here (and nowhere a message could get lost). Nothing secret is in it.
const sessionOpen = chrome.storage.session.setAccessLevel({
  accessLevel: 'TRUSTED_AND_UNTRUSTED_CONTEXTS',
});

const api = new JoblifyApi(
  ORIGIN,
  async (refused) => (await connection).accessToken(refused),
  fetch,
);
const fills = new Fills(new Runs(sessionStore), api, chromeBrowser, formAddress, Date.now);

async function answer(
  request: ExtensionRequest,
  beside?: Beside,
): Promise<
  ExtensionHello | ExtensionAccount | ExtensionConnect | ExtensionFinished | ExtensionAutofill
> {
  const jobfily = await connection;
  switch (request.type) {
    case 'hello':
      return { version: chrome.runtime.getManifest().version };
    case 'account':
      return { connected: (await api.account()) === request.email };
    case 'connect':
      return { url: await jobfily.begin() };
    case 'finish_connecting':
      return { result: await jobfily.finish(request.url) };
    case 'autofill': {
      await sessionOpen;
      // The form opens and fills after the answer.
      const { result } = await fills.start(request.jobId, request.email, beside).catch(() => ({
        result: 'failed' as const,
      }));
      return { result };
    }
  }
}

// Chrome stops this worker whenever it is idle and starts it again for the next event, so every
// listener is added here, at once, and none of them counts on what an earlier one remembered.

// Messages from Joblify's own pages. The manifest lets no other site send one; the origin is checked
// again because a match pattern with no port allows every port.
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  const request = ExtensionRequest.safeParse(message);
  if (sender.origin !== ORIGIN || !request.success) return;
  const { tab } = sender;
  answer(request.data, tab && { windowId: tab.windowId, index: tab.index }).then(reply, () =>
    reply({ error: 'failed' }),
  );
  return true; // The reply comes later.
});

chrome.runtime.onConnectExternal.addListener((port) => {
  if (port.sender?.origin === ORIGIN && port.name === EXTENSION_NEWS) listens(port);
  else port.disconnect();
});

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  const asked = ToWorker.safeParse(message);
  if (sender.id !== chrome.runtime.id || !asked.success) return;
  // The options page speaks for the user; a form's page only for its own tab.
  const own = sender.url?.startsWith(chrome.runtime.getURL('')) === true;
  fills
    .message(asked.data, { tabId: own ? null : (sender.tab?.id ?? -1) })
    .then(reply, () => reply(null));
  return true;
});

// Both: "loading" is the earliest moment a script can be asked for, "complete" the surest.
chrome.tabs.onUpdated.addListener((tabId, { status }) => {
  if (status !== undefined) void fills.pageLoaded(tabId);
});
chrome.tabs.onRemoved.addListener((tabId) => void fills.tabClosed(tabId));
chrome.tabs.onReplaced.addListener((tabId, old) => void fills.tabReplaced(old, tabId));
chrome.alarms.onAlarm.addListener(({ name }) => void fills.alarm(name));
chrome.notifications.onClicked.addListener((id) => void fills.noticeClicked(id, null));
chrome.notifications.onButtonClicked.addListener((id, n) => void fills.noticeClicked(id, n));
chrome.storage.local.onChanged.addListener(({ [CONNECTION]: changed }) => {
  // A refresh keeps the client id; each connecting has a new one.
  const clientId = (kept: unknown) => (kept as { clientId?: string } | undefined)?.clientId;
  if (changed?.oldValue && clientId(changed.oldValue) !== clientId(changed.newValue))
    void fills.forgetAll();
});
chrome.storage.session.onChanged.addListener((changes) => {
  for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
    if (!key.startsWith(NOTE)) continue;
    const note = Note.safeParse(newValue).data;
    if ((note?.unsaved.length ?? 0) > 0) void fills.saveLeft(key.slice(NOTE.length));
    const clickedAt = note?.clickedAt ?? null;
    if (clickedAt !== null && Note.safeParse(oldValue).data?.clickedAt !== clickedAt)
      void fills.submitClicked(key.slice(NOTE.length));
  }
});
