// @vitest-environment jsdom
import type { AutofillPlan } from '@jobfily/shared';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Answers, ToWorker } from '../fill/messages';
import { newRun } from '../fill/run';
import type { PageKind } from '../form/types';
import { fillPage } from '../form/fill-page';
import { general } from '../sites/general';
import { addBrowserParts } from '../sites/general/browser-parts';
import { nextTask } from '../sites/dom';
import { openPage } from '../sites/open-page';
import { FormPage } from './form-page';

// The page's part as a whole, in Chrome and with its worker, is in e2e/tests/extension/.

const plan: AutofillPlan = {
  job: {
    id: '1',
    title: 'Backend Engineer',
    company: 'Example Labs',
    countries: ['PT'],
    status: 'open',
    ats: 'greenhouse',
    boardSlug: 'examplelabs',
    externalId: '1',
    url: 'https://forms.example/1',
  },
  email: 'sam@example.com',
  answers: {},
  workHistory: { work: [], education: [] },
  savedAnswers: [],
  jobAnswers: [],
  resume: null,
};

/** What was put in the page outside its own head and body. */
const added = () =>
  [...document.documentElement.children].filter((el) => !['HEAD', 'BODY'].includes(el.tagName));

beforeAll(addBrowserParts);
beforeEach(() => {
  openPage('general', 'breezy');
  // The page's waits pass when the test says so, however busy the computer is.
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
});

/** Lets the page work, with no time passing for its timers, until `done`. */
async function settled(done: () => boolean) {
  while (!done()) await nextTask();
}
/** What is under way but waits for no timer comes to its end. */
async function quiet() {
  for (let i = 0; i < 20; i++) await nextTask();
}

/** A run's page, whose site says what the page is when the test says so. */
async function open() {
  let ready: (kind: PageKind) => void = () => undefined;
  const run = { ...newRun('r1', '1', Date.now()), tabId: 7 };
  const told: ToWorker['type'][] = [];
  const send = async <M extends ToWorker>(message: M) => {
    told.push(message.type);
    const answers: Partial<Answers> = {
      hello: { run, place: 'own' },
      material: { plan, resume: null },
    };
    return (answers[message.type as keyof Answers] ?? null) as Answers[M['type']] | null;
  };
  await FormPage.open({
    site: { ...general, ready: () => new Promise((resolve) => (ready = resolve)) },
    fillPage,
    send,
    store: {
      get: async () => ({}),
      set: async () => undefined,
      remove: async () => undefined,
      onChange: () => undefined,
    },
    now: Date.now,
    lost: () => false,
  });
  await settled(() => told.includes('material'));
  await quiet();
  return { ready: (kind: PageKind) => ready(kind), told };
}
afterEach(() => {
  vi.useRealTimers();
  added().forEach((element) => element.remove());
});

// A page that sends the browser on by script has no form either, and is gone a moment later.
it('a page without a form is told only once it has stood for a moment', async () => {
  const { ready, told } = await open();
  ready('no_form');
  await vi.advanceTimersByTimeAsync(900);
  await quiet();
  expect(told).not.toContain('page');
  await vi.advanceTimersByTimeAsync(200);
  await settled(() => told.includes('page'));
});

describe('the bar', () => {
  // A site that takes over the page its server sent draws all of it anew when something was added.
  it('comes only once the form is ready', async () => {
    const { ready, told } = await open();
    expect(added()).toEqual([]);
    ready('form');
    await settled(() => told.includes('page'));
    expect(added()).toHaveLength(1);
  });

  it('does not wait for a form that stays away', async () => {
    await open();
    await vi.advanceTimersByTimeAsync(900);
    expect(added()).toEqual([]);
    await vi.advanceTimersByTimeAsync(200);
    await quiet();
    expect(added()).toHaveLength(1);
  });
});
