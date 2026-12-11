import type { Application, AutofillRun, ExtensionHello } from '@jobfily/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Fills } from './fills';

// When a job reads as filling, and when the api is asked. The extension and the api are played here;
// the api's real answers are in e2e/tests/autofill.spec.ts.

const at = (second: number) => new Date(Date.UTC(2026, 11, 10, 8, 0, second)).toISOString();
const run = (second: number, change: Partial<AutofillRun> = {}): AutofillRun => ({
  state: 'filling',
  failure: null,
  filled: 0,
  total: 0,
  needsYou: [],
  startedAt: at(0),
  updatedAt: at(second),
  ...change,
});
const card = (
  jobId: string,
  autofill: AutofillRun | null,
  stage: Application['stage'] = 'saved',
): Application => ({
  jobId,
  title: `Job ${jobId}`,
  company: 'Example Labs',
  url: 'https://example.com/jobs/1',
  jobStatus: 'open',
  arrangement: null,
  countries: [],
  stage,
  closedReason: null,
  savedAt: at(0),
  appliedAt: stage === 'applied' ? at(1) : null,
  appliedHow: stage === 'applied' ? 'extension' : null,
  stageChangedAt: at(0),
  autofill,
  keptAnswers: 0,
});
const FAILED = run(5, { state: 'failed', failure: 'tab_closed' });

let cards: Application[] | Error;
let asked: number;
let visible: boolean;
let extension: ExtensionHello | null;
let news: () => void;
let reply: Awaited<ReturnType<ConstructorParameters<typeof Fills>[0]['fill']>>;

const make = () =>
  new Fills({
    hello: async () => extension,
    fill: async () => reply,
    onNews: (heard) => (news = heard),
    cards: async () => {
      asked += 1;
      if (cards instanceof Error) throw cards;
      return cards;
    },
    visible: () => visible,
    failed: () => undefined,
  });

/** A page that shows job 1, with the store watching as the app has it. */
function open() {
  const fills = make();
  fills.watch();
  return fills;
}
const said = (fills: Fills) => fills.get().said;
const view = (fills: Fills, jobId = '1') => fills.get().viewOf(jobId);
const job = { id: '1', title: 'Job 1' };
const seconds = (n: number) => vi.advanceTimersByTimeAsync(n * 1000);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(at(10)) });
  cards = [];
  asked = 0;
  visible = true;
  extension = { version: '0.1.0', connected: true };
  reply = 'started';
});
afterEach(() => vi.useRealTimers());

describe('a click on Autofill', () => {
  it('shows Filling at once, saves the job and asks the extension without waiting for either', async () => {
    const fills = open();
    await seconds(0);
    const saved = vi.fn();
    void fills.start(job, saved);
    expect(view(fills).button).toBe('Filling…');
    expect(saved).toHaveBeenCalledOnce();
  });

  it('a second click while it fills starts nothing', async () => {
    const fills = open();
    await seconds(0);
    const saved = vi.fn();
    void fills.start(job, saved);
    void fills.start(job, saved);
    await seconds(0);
    void fills.start(job, saved);
    expect(saved).toHaveBeenCalledOnce();
  });

  it('without the extension nothing is saved, and the install steps are asked for', async () => {
    extension = null;
    const fills = open();
    await seconds(0);
    const saved = vi.fn();
    await fills.start(job, saved);
    expect(saved).not.toHaveBeenCalled();
    expect(view(fills).button).toBe('Autofill');
    expect(fills.get().installing).toBe(true);
    fills.closeInstall();
    expect(fills.get().installing).toBe(false);
  });

  it('an extension that is not connected, or could not start, says so, and nothing is asked again and again', async () => {
    for (const [answer, words] of [
      ['not_connected', 'not connected'],
      ['failed', 'could not start'],
      ['no_answer', 'did not answer'],
    ] as const) {
      reply = answer;
      asked = 0;
      const fills = open();
      await seconds(0);
      await fills.start(job, () => undefined);
      expect(view(fills).status).toContain(words);
      expect(said(fills)).toContain('Job 1');
      await seconds(60);
      expect(asked).toBe(0);
    }
  });
});

describe('following a fill', () => {
  it('asks while it fills, shows how it went, and stops once it is filled', async () => {
    const fills = open();
    await seconds(0);
    await fills.start(job, () => undefined);
    cards = [card('1', run(1, { filled: 4, total: 9 }))];
    await seconds(3);
    expect(view(fills).status).toBe('4 of 9 filled so far');
    cards = [card('1', run(9, { state: 'filled', filled: 9, total: 9 }))];
    await seconds(3);
    expect(view(fills).status).toContain('ready for you');
    expect(said(fills)).toBe('Job 1: Filled: ready for you to review and submit');
    const before = asked;
    await seconds(120);
    expect(asked).toBe(before);
  });

  it('after Retry, the old failure never comes back before the extension has said something new', async () => {
    cards = [card('1', FAILED)];
    const fills = open();
    await fills.load();
    await fills.start(job, () => undefined);
    await seconds(10);
    expect(view(fills).button).toBe('Filling…');
    cards = [card('1', run(30, { state: 'failed', failure: 'no_form' }))];
    await seconds(3);
    expect(view(fills).status).toContain('No application form');
  });

  it('an answer asked for before the click, showing an end this page did not know, is not the new fill’s', async () => {
    const fills = open();
    await seconds(0);
    cards = [card('1', FAILED)];
    const before = fills.load();
    void fills.start(job, () => undefined);
    await before;
    expect(view(fills).button).toBe('Filling…');
    await seconds(10);
    expect(view(fills).button).toBe('Filling…');
  });

  it('an earlier failure that the save’s answer brings is not the new fill’s either', async () => {
    const fills = open();
    await seconds(0);
    await fills.start(job, () => fills.learnCard(card('1', FAILED)));
    cards = [card('1', FAILED)];
    await seconds(10);
    expect(view(fills).button).toBe('Filling…');
  });

  it('a fill that failed before the save was answered is the new fill’s, and shows at once', async () => {
    const fills = open();
    await seconds(0);
    const closed = run(12, { state: 'failed', failure: 'job_closed', startedAt: at(11) });
    await fills.start(job, () => undefined);
    fills.learnCard(card('1', closed));
    expect(view(fills).status).toBe('This job is no longer open.');
    expect(said(fills)).toBe('Job 1: This job is no longer open.');
  });

  it('a fill the api never hears of fails after two minutes, and the asking stops', async () => {
    const fills = open();
    await seconds(0);
    cards = [card('1', null)];
    await fills.start(job, () => undefined);
    await seconds(110);
    expect(view(fills).button).toBe('Filling…');
    await seconds(30);
    expect(view(fills)).toMatchObject({ button: 'Retry', problem: true });
    const before = asked;
    await seconds(120);
    expect(asked).toBe(before);
  });

  it('a check left unsolved is asked about less and less often', async () => {
    cards = [card('1', run(5, { state: 'needs_check' }))];
    const fills = open();
    await fills.load();
    asked = 0;
    await seconds(60);
    const first = asked;
    asked = 0;
    await seconds(60);
    expect(first).toBeGreaterThan(20);
    expect(asked).toBeLessThanOrEqual(6);
  });

  it('a check left unsolved for ten minutes is asked about no more, on this page or the next', async () => {
    cards = [card('1', run(5, { state: 'needs_check' }))];
    const fills = open();
    await fills.load();
    await seconds(600);
    asked = 0;
    await seconds(120);
    expect(asked).toBe(0);
    await open().load();
    asked = 0;
    await seconds(60);
    expect(asked).toBe(0);
  });

  it('asks nothing while the page is hidden, and at once when it is back', async () => {
    const fills = open();
    await seconds(0);
    await fills.start(job, () => undefined);
    visible = false;
    fills.looked();
    await seconds(60);
    expect(asked).toBe(0);
    visible = true;
    cards = [card('1', run(50, { state: 'filled', filled: 2, total: 2 }))];
    fills.looked();
    await seconds(0);
    expect(asked).toBe(1);
    expect(view(fills).status).toContain('ready for you');
  });

  it('a job saved on the page is read again when the user comes back: an answer may be kept for it since', async () => {
    const fills = open();
    await seconds(0);
    fills.learnCard(card('1', null));
    fills.looked();
    expect(asked).toBe(1);
  });

  it('reads the api as soon as the extension has news, also while the page is hidden', async () => {
    const fills = open();
    await seconds(0);
    await fills.start(job, () => undefined);
    visible = false;
    fills.looked();
    cards = [card('1', run(1, { state: 'filled', filled: 2, total: 2 }))];
    news();
    await seconds(0);
    expect(view(fills).status).toContain('ready for you');
  });

  it('news that comes while the api is read is read after it', async () => {
    const fills = open();
    await seconds(0);
    await fills.start(job, () => undefined);
    cards = [card('1', run(1, { filled: 1, total: 2 }))];
    void fills.load();
    cards = [card('1', run(1, { state: 'filled', filled: 2, total: 2 }))];
    news();
    news();
    await seconds(0);
    expect(view(fills).status).toContain('ready for you');
    expect(asked).toBe(2);
  });

  it('a page that shows no card has nothing to ask when it is looked at again', async () => {
    const fills = open();
    await seconds(0);
    fills.looked();
    await seconds(60);
    expect(asked).toBe(0);
  });

  it('an api that does not answer ends nothing: it is asked again', async () => {
    const fills = open();
    await seconds(0);
    await fills.start(job, () => undefined);
    cards = new Error('down');
    await seconds(20);
    expect(view(fills).button).toBe('Filling…');
    cards = [card('1', run(20, { state: 'filled', filled: 1, total: 1 }))];
    await seconds(11);
    expect(view(fills).status).toContain('ready for you');
  });

  it('two jobs at once each keep their own state', async () => {
    const fills = open();
    await seconds(0);
    await fills.start(job, () => undefined);
    await fills.start({ id: '2', title: 'Job 2' }, () => undefined);
    cards = [card('1', run(8, { state: 'filled', filled: 3, total: 3 })), card('2', run(8))];
    await seconds(3);
    expect(view(fills, '1').status).toContain('ready for you');
    expect(view(fills, '2').button).toBe('Filling…');
    expect(said(fills)).toContain('Job 1');
    expect(said(fills)).not.toContain('Job 2');
  });

  it('gives each new list to the page, which shows where the cards stand', async () => {
    const fills = open();
    const lists: Application[][] = [];
    const stop = fills.onCards((list) => lists.push(list));
    await fills.load();
    cards = [card('1', run(8, { state: 'filled' }), 'applied')];
    fills.looked();
    await seconds(0);
    expect(lists.at(-1)![0]!.stage).toBe('applied');
    stop();
    fills.looked();
    await seconds(0);
    expect(lists).toHaveLength(2);
  });

  it('a run that is gone, the job saved anew in another tab, is nothing to read out', async () => {
    cards = [card('1', FAILED)];
    const fills = open();
    await fills.load();
    cards = [card('1', null)];
    await fills.load();
    expect(view(fills).status).toBeNull();
    expect(said(fills)).toBe('');
  });

  it('a card taken off the tracker forgets its fill', async () => {
    cards = [card('1', FAILED)];
    const fills = open();
    await fills.load();
    fills.forget('1');
    expect(view(fills)).toMatchObject({ button: 'Autofill', status: null });
  });
});
