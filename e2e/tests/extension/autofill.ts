import type { Page } from '@playwright/test';
import { webUrl } from '../mail.js';
import { type ExtensionBrowser, expect } from './fixture.js';

/** Where the made-up forms are: the extension is built with permission for it. */
export const SITE = 'apply.example.com';

/** Clicks Autofill on a job, as the web app does: a message from a page signed in to `browser.email`. */
export async function autofill(browser: ExtensionBrowser, jobId: string): Promise<string> {
  let app = browser.context.pages().find((page) => page.url().startsWith(webUrl()));
  if (!app) {
    app = browser.context.pages()[0]!;
    await app.goto(webUrl());
  }
  const answer = await app.evaluate(
    ([id, job, email]) => chrome.runtime.sendMessage(id!, { type: 'autofill', jobId: job, email }),
    [browser.id, jobId, browser.email],
  );
  return (answer as { result: string }).result;
}

/** Clicks Autofill, and gives the tab the form opens in. */
export async function openForm(browser: ExtensionBrowser, jobId: string): Promise<Page> {
  const opened = browser.context.waitForEvent('page');
  expect(await autofill(browser, jobId)).toBe('started');
  return opened;
}

export const bar = (page: Page) => page.getByRole('region', { name: 'Jobfily', exact: true });

export interface Notice {
  id: string;
  title: string;
  message: string;
}

/** Keeps what the extension says in notifications: Chrome shows them outside any page. */
export async function listenToNotices(browser: ExtensionBrowser): Promise<() => Promise<Notice[]>> {
  const listen = () =>
    browser.worker.evaluate(() => {
      const at = globalThis as unknown as { said?: object[] };
      if (at.said) return;
      at.said = [];
      const { create } = chrome.notifications;
      chrome.notifications.create = ((id: string, options: { title: string; message: string }) => {
        at.said!.push({ id, title: options.title, message: options.message });
        return (create as (...a: unknown[]) => unknown)(id, options);
      }) as unknown as typeof chrome.notifications.create;
    });
  await listen();
  return () =>
    browser.worker.evaluate(() => (globalThis as unknown as { said?: Notice[] }).said ?? []);
}

/** The notifications on screen now. */
export const shown = (browser: ExtensionBrowser) =>
  browser.worker.evaluate(async () => Object.keys(await chrome.notifications.getAll()));

/** A click on a notification, or on one of its buttons: nothing in a page can do it. */
export const clickNotice = (browser: ExtensionBrowser, id: string, button?: number) =>
  browser.worker.evaluate(
    ([notice, n]) => {
      // Undocumented, and in Chrome since the first extensions: tests only.
      type Dispatch = { dispatch(...args: unknown[]): void };
      if (n === undefined) (chrome.notifications.onClicked as unknown as Dispatch).dispatch(notice);
      else
        (chrome.notifications.onButtonClicked as unknown as Dispatch).dispatch(notice, n as number);
    },
    [id, button] as const,
  );

/** The address of the tab in front. */
export const frontTab = (browser: ExtensionBrowser) =>
  browser.worker.evaluate(
    async () => (await chrome.tabs.query({ active: true, lastFocusedWindow: true }))[0]?.url,
  );

/** A minute (or half of one) goes by: the waiting alarm's moment is now, or in so many milliseconds. */
export const timePasses = (browser: ExtensionBrowser, inMs = 0) =>
  browser.worker.evaluate(async (ms) => {
    const kept = await chrome.storage.session.get(null);
    for (const [key, value] of Object.entries(kept))
      if (key.startsWith('run:'))
        await chrome.storage.session.set({ [key]: { ...(value as object), deadline: 0 } });
    for (const { name } of await chrome.alarms.getAll())
      await chrome.alarms.create(name, { when: Date.now() + ms });
  }, inMs);

/** What the extension still keeps of its runs. */
export const keptRuns = (browser: ExtensionBrowser) =>
  browser.worker.evaluate(async () => Object.keys(await chrome.storage.session.get(null)));
