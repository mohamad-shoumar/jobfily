import { FILLING, holdScriptedSubmits } from '../page/hold';
import type { Beside } from './fills';

export interface Notice {
  title: string;
  message: string;
  buttons?: string[];
  /** Until the user answers it. */
  stays?: boolean;
}

/** What a fill needs of Chrome. */
export interface Browser {
  openTab(url: string, beside?: Beside): Promise<number>;
  /**
   * Puts the content script in the tab's page; a second time does nothing. `loading`: the page is not
   * there yet, and another event follows. `broken`: the browser shows an error instead of the page.
   */
  inject(tabId: number): Promise<'in' | 'loading' | 'no_access' | 'broken'>;
  front(tabId: number): Promise<void>;
  /** The tab the user looks at. */
  activeTab(): Promise<number | null>;
  /** The address of the tab's page; empty where the extension is not allowed. */
  addressOf(tabId: number): Promise<string>;
  alarm(name: string, at: number): Promise<void>;
  clearAlarm(name: string): void;
  notice(id: string, notice: Notice): Promise<void>;
  clearNotice(id: string): void;
  openOptions(): Promise<void>;
  /** Joblify's own pages that listen: Joblify knows more about a fill. */
  tellPages(): void;
}

/** The Joblify pages that wait for news. Chrome forgets them with this worker, and tells them so. */
const pages = new Set<chrome.runtime.Port>();
export function listens(page: chrome.runtime.Port): void {
  pages.add(page);
  page.onDisconnect.addListener(() => pages.delete(page));
}

/** A tab or notification that went away meanwhile is not an error. */
const gone = () => {};

export const chromeBrowser: Browser = {
  /**
   * In front: the user just asked for this page and sees it being filled, and Chrome slows down the
   * timers of a page nobody looks at.
   */
  async openTab(url, beside) {
    const tab = await chrome.tabs.create({
      url,
      active: true,
      ...(beside && { windowId: beside.windowId, index: beside.index + 1 }),
    });
    // Chrome empties a tab it puts to sleep, and only what the user typed keeps it from that.
    await chrome.tabs.update(tab.id!, { autoDiscardable: false }).catch(gone);
    return tab.id!;
  },

  async inject(tabId) {
    // At once: Chrome would wait until the page is idle, and the script waits for the form by itself.
    const put = { target: { tabId }, injectImmediately: true };
    for (let tries = 3; ; tries--) {
      try {
        await chrome.scripting.executeScript({
          ...put,
          world: 'MAIN',
          func: holdScriptedSubmits,
          args: [FILLING],
        });
        await chrome.scripting.executeScript({ ...put, files: ['content.js'] });
        return 'in';
      } catch {
        const tab = await chrome.tabs.get(tabId).catch(() => null);
        if (tab?.status !== 'complete') return 'loading';
        // A page that sends the browser on by script goes away in the middle: the next one is there.
        if (tries > 1) continue;
        // A page's address is shown only where the extension is allowed.
        return tab.url === undefined ? 'no_access' : 'broken';
      }
    }
  },

  async front(tabId) {
    const tab = await chrome.tabs.update(tabId, { active: true }).catch(gone);
    if (tab) await chrome.windows.update(tab.windowId, { focused: true }).catch(gone);
  },

  async activeTab() {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tab?.id ?? null;
  },

  async addressOf(tabId) {
    return (await chrome.tabs.get(tabId).catch(gone))?.url ?? '';
  },

  async alarm(name, at) {
    await chrome.alarms.create(name, { when: at });
  },

  clearAlarm(name) {
    void chrome.alarms.clear(name);
  },

  async notice(id, { title, message, buttons = [], stays = false }) {
    await chrome.notifications.create(id, {
      type: 'basic',
      iconUrl: chrome.runtime.getURL('icons/128.png'),
      title,
      message,
      buttons: buttons.map((text) => ({ title: text })),
      requireInteraction: stays,
    });
  },

  clearNotice(id) {
    void chrome.notifications.clear(id);
  },

  openOptions: () => chrome.runtime.openOptionsPage(),

  tellPages() {
    for (const page of pages) page.postMessage(null);
  },
};
