import type { PageStore } from './form-page';

/** chrome.storage.session, as the form's page and the options page see it. */
export const sessionStore: PageStore = {
  get: (key) => chrome.storage.session.get(key),
  set: (items) => chrome.storage.session.set(items),
  remove: (keys) => chrome.storage.session.remove(keys),
  onChange(listener, signal) {
    const changed = (changes: Record<string, chrome.storage.StorageChange>) => {
      for (const [key, { newValue }] of Object.entries(changes)) listener(key, newValue);
    };
    chrome.storage.session.onChanged.addListener(changed);
    signal.addEventListener('abort', () =>
      chrome.storage.session.onChanged.removeListener(changed),
    );
  },
};
