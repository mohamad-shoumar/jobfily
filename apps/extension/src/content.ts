import type { Answers, ToWorker } from './fill/messages';
import { fillPage } from './form/fill-page';
import { FormPage } from './page/form-page';
import { sessionStore } from './page/store';
import { siteFor } from './sites/index';

/**
 * The script in the page of an application form. The service worker puts it only in the tabs it
 * opened, once for each page: a second one in the same page does nothing.
 */
const page = globalThis as { jobfilyHere?: boolean };

const send = async <M extends ToWorker>(message: M): Promise<Answers[M['type']] | null> => {
  try {
    return (await chrome.runtime.sendMessage<M, Answers[M['type']] | null>(message)) ?? null;
  } catch {
    // The extension was updated or switched off under the page.
    return null;
  }
};

if (!page.jobfilyHere) {
  page.jobfilyHere = true;
  void FormPage.open({
    site: siteFor(new URL(location.href)),
    fillPage,
    send,
    store: sessionStore,
    now: Date.now,
    lost: () => chrome.runtime?.id === undefined,
  }).then((opened) => {
    if (!opened) page.jobfilyHere = false;
  });
}
