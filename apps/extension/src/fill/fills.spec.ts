import type {
  AnswerInput,
  AutofillPlan,
  AutofillReport,
  SaveAnswers,
  UndoAnswer,
} from '@jobfily/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { JoblifyApi } from '../api';
import type { PageResult } from '../form/types';
import type { Browser, Notice } from './browser';
import { Fills } from './fills';
import type { SessionStore } from './keys';
import type { Answers } from './messages';
import { NO_NOTE } from './run';
import { Runs } from './runs';
import type { Note } from './stored';

// The real extension, browser and api are in e2e/tests/extension/. Here Chrome and the server are
// small stand-ins that keep what they were told, so a test can stop the worker or close a tab at any
// moment and look at what the user and Joblify would see.

class Session implements SessionStore {
  readonly kept = new Map<string, unknown>();
  async get(key: string | null) {
    const all = Object.fromEntries(structuredClone([...this.kept]));
    return key === null ? all : key in all ? { [key]: all[key] } : {};
  }
  async set(items: Record<string, unknown>) {
    for (const [key, value] of Object.entries(items)) this.kept.set(key, structuredClone(value));
  }
  async remove(keys: string[]) {
    for (const key of keys) this.kept.delete(key);
  }
}

class Chrome implements Browser {
  tabs: { id: number; url: string; opened: string }[] = [];
  put: 'in' | 'loading' | 'no_access' | 'broken' = 'in';
  active: number | null = null;
  notices = new Map<string, Notice>();
  alarms = new Map<string, number>();
  optionsOpened = 0;
  /** What Joblify knew each time its pages were told to look. */
  told: string[] = [];
  knows = () => '';
  tellPages() {
    this.told.push(this.knows());
  }
  async openTab(url: string) {
    this.tabs.push({ id: 100 + this.tabs.length, url, opened: url });
    return (this.active = this.tabs.at(-1)!.id);
  }
  async inject() {
    return this.put;
  }
  async front(tabId: number) {
    this.active = tabId;
  }
  async activeTab() {
    return this.active;
  }
  async addressOf(tabId: number) {
    return this.tabs.find((tab) => tab.id === tabId)?.url ?? '';
  }
  async alarm(name: string, at: number) {
    this.alarms.set(name, at);
  }
  clearAlarm(name: string) {
    this.alarms.delete(name);
  }
  async notice(id: string, notice: Notice) {
    this.notices.set(id, notice);
  }
  clearNotice(id: string) {
    this.notices.delete(id);
  }
  async openOptions() {
    this.optionsOpened++;
  }
}

const job = (id: string, over: Partial<AutofillPlan['job']> = {}): AutofillPlan['job'] => ({
  id,
  title: 'Backend Engineer',
  company: 'Example Labs',
  countries: ['PT'],
  status: 'open',
  ats: 'greenhouse',
  boardSlug: 'examplelabs',
  externalId: id,
  url: `https://forms.example/${id}`,
  ...over,
});

const result = (over: Partial<PageResult> = {}): PageResult => ({
  page: 'form',
  filled: 3,
  total: 3,
  needsYou: [],
  questions: [{ question: 'Name', kind: 'text', required: true, options: [] }],
  hasNext: false,
  steps: [],
  ...over,
});

describe('running an Autofill', () => {
  let now: number;
  let session: Session;
  let chrome: Chrome;
  let runs: Runs;
  let fills: Fills;
  let token: string | null;
  let jobs: Map<string, AutofillPlan['job']>;
  let reports: { jobId: string; report: AutofillReport }[];
  let applied: string[];
  let asked: string[];
  let sent: { path: string; body: unknown }[];
  let down: boolean;

  beforeEach(() => {
    now = Date.parse('2026-12-11T09:00:00Z');
    session = new Session();
    chrome = new Chrome();
    token = 'jfa_1';
    jobs = new Map([
      ['1', job('1')],
      ['2', job('2')],
    ]);
    reports = [];
    applied = [];
    asked = [];
    sent = [];
    down = false;
    chrome.knows = () => (applied.length > 0 ? 'applied' : (reports.at(-1)?.report.state ?? ''));
    newWorker();
  });

  const server = async (url: unknown, init?: RequestInit) => {
    if (down) throw new TypeError('Failed to fetch');
    const path = String(url).replace('https://jobfily.example/api/autofill/', '');
    asked.push(path);
    if (path === 'resume') return new Response(Uint8Array.of(1, 2, 3));
    const [, jobId, what, more] = path.split('/') as [string, string, string?, string?];
    if (what && !jobs.has(jobId)) return new Response(null, { status: 404 });
    if (what === 'run') reports.push({ jobId, report: JSON.parse(String(init!.body)) });
    if (what === 'applied') applied.push(jobId);
    if (what === 'answers') sent.push({ path, body: JSON.parse(String(init!.body)) });
    if (what === 'answers' && !more) {
      const { forAllJobs, forThisJob, profile } = JSON.parse(String(init!.body)) as SaveAnswers;
      const keep = (saved: AnswerInput[]) => ({
        saved: saved.map((a) => ({ ...a, updatedAt: '2026-12-11T09:00:00Z' })),
        refused: [],
      });
      const facts = profile?.noticePeriod ? ['noticePeriod'] : [];
      return Response.json({
        forAllJobs: keep(forAllJobs),
        forThisJob: keep(forThisJob),
        profile: facts,
      });
    }
    if (what) return new Response(null, { status: 204 });
    const found = jobs.get(jobId);
    if (!found) return new Response(null, { status: 404 });
    const plan: AutofillPlan = {
      job: found,
      email: 'sam@example.com',
      answers: {},
      workHistory: { work: [], education: [] },
      savedAnswers: [],
      jobAnswers: [],
      resume: { fileName: 'Sam_Example.pdf', sizeBytes: 3 },
    };
    return Response.json(plan);
  };

  /** Chrome stopped the worker and started it again: only the session storage is left. */
  function newWorker() {
    runs = new Runs(session);
    const api = new JoblifyApi(
      'https://jobfily.example',
      async () => token,
      server as typeof fetch,
    );
    fills = new Fills(
      runs,
      api,
      chrome,
      (j) => j.url,
      () => now,
    );
  }

  const start = async (jobId = '1', email = 'sam@example.com') => {
    const started = await fills.start(jobId, email);
    await started.done;
    return started.result;
  };
  const run = async (jobId = '1') => (await runs.all()).find((r) => r.jobId === jobId)!;
  const tab = (jobId = '1') => chrome.tabs.findLast((t) => t.opened.endsWith(`/${jobId}`))!.id;
  const page = async (over: Partial<PageResult> = {}, jobId = '1') =>
    fills.message(
      { type: 'page', run: (await run(jobId)).id, result: result(over) },
      { tabId: tab(jobId) },
    );
  /** A page opened in the job's tab and asks whose it is. */
  const hello = async (jobId = '1', from = '') =>
    (await fills.message({ type: 'hello', from }, { tabId: tab(jobId) })) as Answers['hello'];
  /** The job's tab shows another page. */
  const leadTo = (url: string, jobId = '1') => {
    chrome.tabs.find((t) => t.id === tab(jobId))!.url = url;
  };
  const last = (jobId = '1') => reports.findLast((r) => r.jobId === jobId)!.report;
  const note = async (over: Partial<Note>, jobId = '1') =>
    runs.keepNote((await run(jobId)).id, { ...NO_NOTE, ...over });

  it('opens the form, gives its page the plan and the CV, and ends filled in front', async () => {
    expect(await start()).toBe('started');
    expect(chrome.tabs.map((t) => t.url)).toEqual(['https://forms.example/1']);
    expect(last().state).toBe('filling');
    const { run: here } = (await hello())!;
    expect(here).toMatchObject({ jobId: '1', state: 'filling' });
    const material = await fills.message({ type: 'material', run: here.id }, { tabId: tab() });
    expect(material?.plan.email).toBe('sam@example.com');
    expect(material?.resume).toEqual({ fileName: 'Sam_Example.pdf', base64: btoa('\x01\x02\x03') });

    chrome.active = 7;
    await page({
      filled: 14,
      total: 17,
      needsYou: [{ id: 'a', question: 'Why?', required: true }],
    });
    expect(last()).toMatchObject({ state: 'filled', filled: 14, total: 17, needsYou: ['Why?'] });
    expect(chrome.active).toBe(tab());
    expect([...chrome.notices.values()][0]?.title).toBe('14 of 17 filled, 1 needs you');
    // The plan and the CV were asked for once each.
    expect(asked.filter((path) => path === 'resume' || path === 'jobs/1')).toHaveLength(2);
  });

  it('opens nothing without a connection', async () => {
    token = null;
    expect(await start()).toBe('not_connected');
    expect(chrome.tabs).toEqual([]);
  });

  it('opens nothing, and tells nobody, when the page is signed in to another account', async () => {
    expect(await start('1', 'alex@example.com')).toBe('not_connected');
    expect(chrome.tabs).toEqual([]);
    expect(reports).toEqual([]);
    expect(session.kept.size).toBe(0);
  });

  it('a closed job is reported without opening its form', async () => {
    jobs.set('1', job('1', { status: 'closed' }));
    expect(await start()).toBe('started');
    expect(chrome.tabs).toEqual([]);
    expect(last()).toMatchObject({ state: 'failed', failure: 'job_closed' });
    // Only a fill that starts puts the job on the tracker, so its start is told first.
    expect(reports.map(({ report }) => report.state)).toEqual(['filling', 'failed']);
    expect([...chrome.notices.values()][0]?.title).toBe('This job is closed');
  });

  it('a second click while it fills opens no second form', async () => {
    await start();
    chrome.active = 7;
    expect(await start()).toBe('already_filling');
    expect(chrome.tabs).toHaveLength(1);
    expect(chrome.active).toBe(tab());
  });

  it('after the worker was stopped, the page still gets its plan, and its end is reported', async () => {
    await start();
    newWorker();
    const { id } = (await hello())!.run;
    expect(await fills.message({ type: 'material', run: id }, { tabId: tab() })).not.toBeNull();
    newWorker();
    await page();
    expect(last().state).toBe('filled');
  });

  it('a page that says nothing for a minute has timed out; one at work has not', async () => {
    await start();
    const { id } = await run();
    now += 50_000;
    await fills.message({ type: 'progress', run: id }, { tabId: tab() });
    now += 50_000;
    await fills.alarm(`fill:${id}`);
    expect((await run()).state).toBe('filling');
    expect(chrome.alarms.get(`fill:${id}`)).toBe(now + 10_000);
    now += 10_000;
    newWorker();
    await fills.alarm(`fill:${id}`);
    expect(last()).toMatchObject({ state: 'failed', failure: 'timed_out' });
    // What the page says after that changes nothing.
    await page();
    expect(last().failure).toBe('timed_out');
  });

  it.each([
    ['no_access', 'no_access'],
    ['broken', 'unexpected'],
  ] as const)('a page the script cannot enter (%s) fails as %s', async (put, failure) => {
    chrome.put = put;
    await start();
    expect(last()).toMatchObject({ state: 'failed', failure });
  });

  it('a page still loading is tried again when it is there', async () => {
    chrome.put = 'loading';
    await start();
    expect(last().state).toBe('filling');
    chrome.put = 'in';
    await fills.pageLoaded(tab());
    expect((await run()).state).toBe('filling');
  });

  it('a closed tab ends the fill, and leaves nothing behind', async () => {
    await start();
    await fills.tabClosed(tab());
    expect(last()).toMatchObject({ state: 'failed', failure: 'tab_closed' });
    expect(session.kept.size).toBe(0);
  });

  it('after a bot check, the form behind it is filled on Continue filling, or when its page opens', async () => {
    await start();
    await hello();
    await page({ page: 'bot_check', questions: [], filled: 0, total: 0 });
    expect(last().state).toBe('needs_check');
    const { id } = await run();
    expect(chrome.notices.get(id)?.message).toContain(
      'Solve the check, then click Continue filling',
    );
    await fills.noticeClicked(id, 0);
    expect(await run()).toMatchObject({ state: 'filling', attempt: 2 });
    await page({ page: 'bot_check', questions: [], filled: 0, total: 0 });
    expect((await hello())?.run).toMatchObject({ state: 'filling', attempt: 3 });
  });

  it('the form’s next page is filled when the user’s click in the form led to it, not after a submit', async () => {
    await start();
    await hello();
    await page({ hasNext: true });
    // Loaded again by the user: what to do is theirs.
    expect((await hello())?.run.state).toBe('filled');
    await note({ wentAt: now });
    leadTo('https://forms.example/1/step-2');
    expect((await hello())?.run.state).toBe('filling');
    await page({ hasNext: true });
    await note({ wentAt: now, clickedAt: now });
    expect((await hello())?.run.state).toBe('filled');
  });

  it('the user’s Next was the form’s send button: the site’s thanks marks the job as applied', async () => {
    await start();
    await hello();
    await page({ hasNext: true });
    await note({ wentAt: now });
    leadTo('https://forms.example/1/thanks');
    await hello();
    await page({ page: 'submitted', questions: [], filled: 0, total: 0 });
    expect(applied).toEqual(['1']);
    expect(last()).toMatchObject({ state: 'filled', failure: null });
  });

  it('a page of thanks without a filled form before it marks nothing', async () => {
    await start();
    await hello();
    await page({ page: 'submitted', questions: [], filled: 0, total: 0 });
    expect(applied).toEqual([]);
    expect(last()).toMatchObject({ state: 'failed', failure: 'no_form' });
  });

  describe('the user leads the tab to another job’s form', () => {
    const lever = (id: string) => `https://jobs.lever.co/example/${id}/apply`;
    beforeEach(async () => {
      jobs.set('1', job('1', { ats: 'lever', externalId: 'one', url: `${lever('one')}/1` }));
      await start();
      await hello();
    });
    const material = async () =>
      fills.message({ type: 'material', run: (await run()).id }, { tabId: tab() });

    it('while it fills: that form gets nothing, and the fill is over', async () => {
      const { id } = await run();
      expect(await material()).not.toBeNull();
      leadTo(lever('two'));
      expect(await fills.message({ type: 'material', run: id }, { tabId: tab() })).toBeNull();
      expect(await hello()).toBeNull();
      expect(last()).toMatchObject({ state: 'failed', failure: 'tab_closed' });
      // Back on the run's own form they can go on.
      leadTo(lever('one'));
      expect((await hello())?.run.state).toBe('failed');
      await fills.message({ type: 'continue', run: id }, { tabId: tab() });
      expect(await material()).not.toBeNull();
    });

    it('at a bot check or after it: neither that page nor Continue filling resumes the run there', async () => {
      await page({ page: 'bot_check', questions: [], filled: 0, total: 0 });
      const { id } = await run();
      leadTo(lever('two'));
      expect(await hello()).toBeNull();
      await fills.message({ type: 'continue', run: id }, { tabId: tab() });
      await fills.noticeClicked(id, 0);
      expect((await run()).state).toBe('needs_check');
    });

    it('its thank-you page does not mark the run’s job as applied', async () => {
      await page();
      await note({ clickedAt: now, wentAt: now });
      const { id } = await run();
      leadTo('https://jobs.lever.co/example/two/thanks');
      expect(await fills.message({ type: 'applied', run: id }, { tabId: tab() })).toBe(false);
      expect(applied).toEqual([]);
      leadTo('https://jobs.lever.co/example/one/thanks');
      expect(await fills.message({ type: 'applied', run: id }, { tabId: tab() })).toBe(true);
    });

    it('what is open about the run is asked in a notification, not on that page', async () => {
      await page();
      await note({ clickedAt: now, wentAt: now });
      const { id } = await run();
      leadTo(lever('two'));
      await hello();
      await fills.alarm(`sent:${id}`);
      expect(chrome.notices.get(`ask:${id}`)?.title).toBe('Did it go through?');
    });
  });

  it('behind a sign-in on another site, the form is filled only after the user says so', async () => {
    await start();
    await hello();
    await page({ page: 'sign_in', questions: [], filled: 0, total: 0 });
    leadTo('https://accounts.example.net/form');
    expect(await hello()).toMatchObject({ place: 'ask', run: { state: 'failed' } });
    const { id } = await run();
    expect(await fills.message({ type: 'material', run: id }, { tabId: tab() })).toBeNull();
    await fills.message({ type: 'continue', run: id }, { tabId: tab() });
    expect(await fills.message({ type: 'material', run: id }, { tabId: tab() })).not.toBeNull();
  });

  it('a tab Chrome gave another id is still the run’s', async () => {
    await start();
    await page();
    const old = tab();
    await fills.tabReplaced(old, 777);
    expect((await run()).tabId).toBe(777);
  });

  it('two jobs at once: each page reaches its own job only', async () => {
    await Promise.all([start('1'), start('2')]);
    await Promise.all([
      page({ filled: 1 }, '1'),
      page({ page: 'sign_in', questions: [], filled: 0, total: 0 }, '2'),
    ]);
    expect(last('1')).toMatchObject({ state: 'filled', filled: 1 });
    expect(last('2')).toMatchObject({ state: 'failed', failure: 'sign_in_needed' });
    // A page may not speak for another tab's run.
    const other = (await run('2')).id;
    expect(await fills.message({ type: 'material', run: other }, { tabId: tab('1') })).toBeNull();
  });

  it('a form that is ready does not pull the user away from another one they are at', async () => {
    await start('1');
    await page();
    await start('2');
    chrome.active = tab('1');
    await page({}, '2');
    expect(chrome.active).toBe(tab('1'));
    expect(chrome.notices.has((await run('2')).id)).toBe(true);
  });

  it('Autofill again on a form still open goes on there: nothing the user did is lost', async () => {
    await start();
    await hello();
    await page({ filled: 1, total: 3 });
    const { id } = await run();
    chrome.active = 7;
    expect(await start()).toBe('started');
    expect(chrome.tabs).toHaveLength(1);
    expect(chrome.active).toBe(tab());
    expect(await run()).toMatchObject({ id, state: 'filling', attempt: 2 });
  });

  it('Autofill again after an unsettled submit asks about that one first', async () => {
    await start();
    await hello();
    await page();
    await note({ clickedAt: now, wentAt: now });
    const { id } = await run();
    await fills.tabClosed(tab());
    chrome.notices.clear();
    expect(await start()).toBe('started');
    expect(chrome.tabs).toHaveLength(1);
    expect(chrome.notices.get(`ask:${id}`)?.title).toBe('Did it go through?');
    expect(chrome.optionsOpened).toBe(1);
  });

  it('starting again after a failure is a new run: the old page has no part in it', async () => {
    await start();
    await hello();
    await page({ page: 'no_form', questions: [], filled: 0, total: 0 });
    const old = (await run()).id;
    expect(await start()).toBe('started');
    expect(await run()).toMatchObject({ state: 'filling', pages: [], attempt: 1 });
    expect((await run()).id).not.toBe(old);
    const late = { type: 'page', run: old, result: result() } as const;
    await fills.message(late, { tabId: 100 });
    expect((await run()).state).toBe('filling');
  });

  it('Joblify out of reach: the click says so, and nothing is begun', async () => {
    down = true;
    expect(await start()).toBe('failed');
    expect(chrome.tabs).toEqual([]);
    expect(session.kept.size).toBe(0);
    expect(chrome.alarms.size).toBe(0);
  });

  it('tells Joblify’s pages to look each time Joblify knows more, and not before', async () => {
    await start();
    await hello();
    await page();
    expect(chrome.told).toEqual(['filling', 'filled']);
    await note({ clickedAt: now });
    await fills.message({ type: 'applied', run: (await run()).id }, { tabId: tab() });
    expect(chrome.told).toEqual(['filling', 'filled', 'applied']);
  });

  it('has nothing to tell them while Joblify cannot be reached', async () => {
    await start();
    down = true;
    await page();
    expect(chrome.told).toEqual(['filling']);
  });

  it('tells Joblify how a fill ended once it can be reached again', async () => {
    await start();
    const { id } = await run();
    down = true;
    await page({ filled: 2 });
    expect(chrome.alarms.get(`tell:${id}`)).toBe(now + 30_000);
    newWorker();
    await fills.alarm(`tell:${id}`);
    expect(last().state).toBe('filling');
    down = false;
    chrome.alarms.clear();
    await fills.alarm(`tell:${id}`);
    expect(last()).toMatchObject({ state: 'filled', filled: 2 });
    expect(chrome.told.at(-1)).toBe('filled');
    expect(chrome.alarms.size).toBe(0);
  });

  it('does not repeat a report Joblify refused', async () => {
    await start();
    jobs.delete('1');
    await page();
    expect(chrome.alarms.size).toBe(0);
  });

  it('forgets every run, what was typed and what was asked, when the account is disconnected', async () => {
    await Promise.all([start('1'), start('2')]);
    await page({}, '1');
    await note({ clickedAt: now });
    await fills.submitClicked((await run()).id);
    await fills.forgetAll();
    expect(session.kept.size).toBe(0);
    expect(chrome.alarms.size).toBe(0);
    expect(chrome.notices.size).toBe(0);
  });

  describe('applied', () => {
    beforeEach(async () => {
      await start();
      await hello();
      await page();
    });
    const say = async (type: 'applied' | 'not_applied', tabId: number | null = tab()) =>
      fills.message({ type, run: (await run()).id }, { tabId });

    it('is never said from a fill alone', async () => {
      expect(await say('applied')).toBe(false);
      expect(applied).toEqual([]);
    });

    it('is said when the success page follows the user’s submit click', async () => {
      await note({ clickedAt: now });
      await fills.submitClicked((await run()).id);
      expect(await say('applied')).toBe(true);
      expect(applied).toEqual(['1']);
      await say('applied');
      expect(applied).toEqual(['1']);
      expect(chrome.alarms.size).toBe(0);
    });

    it('is asked about when no success page came in 30 seconds', async () => {
      await note({ clickedAt: now });
      const { id } = await run();
      await fills.submitClicked(id);
      expect(chrome.alarms.get(`sent:${id}`)).toBe(now + 30_000);
      await fills.alarm(`sent:${id}`);
      expect((await run()).asking).toBe(true);
      expect(applied).toEqual([]);
      await say('not_applied');
      expect((await run()).asking).toBe(false);
      expect(applied).toEqual([]);
    });

    it.each([
      [0, ['1']],
      [1, []],
    ])('is asked in a notification when the tab was closed (button %i)', async (button, said) => {
      await note({ clickedAt: now });
      const { id } = await run();
      await fills.tabClosed(tab());
      expect(chrome.notices.get(`ask:${id}`)).toMatchObject({
        title: 'Did it go through?',
        buttons: ['Yes', 'No'],
      });
      await fills.noticeClicked(`ask:${id}`, button);
      expect(applied).toEqual(said);
      expect(session.kept.size).toBe(0);
    });

    it('is still said by the site after a No that came too early', async () => {
      await note({ denied: true });
      expect(await say('applied')).toBe(true);
    });

    it('a No from the options page is not asked for again when the tab, on a site it may not enter, is closed', async () => {
      await note({ clickedAt: now });
      await say('not_applied', null);
      await fills.tabClosed(tab());
      expect(chrome.notices.size).toBe(0);
      expect(session.kept.size).toBe(0);
    });

    it('a No for a closed form leaves nothing waiting: its answers were saved as they were typed', async () => {
      await note({ clickedAt: now });
      await fills.tabClosed(tab());
      await say('not_applied', null);
      expect(session.kept.size).toBe(0);
      expect(chrome.notices.size).toBe(0);
    });

    it('is asked again when Joblify could not be told', async () => {
      await note({ clickedAt: now });
      down = true;
      expect(await say('applied')).toBe(false);
      expect((await run()).asking).toBe(true);
      down = false;
      expect(await say('applied')).toBe(true);
    });
  });

  describe('answers the page saves as the user leaves each field', () => {
    const notice = { question: 'Notice period', answer: '1 month' };
    const save = async (forAllJobs: boolean, tabId: number | null = tab()) =>
      fills.message(
        {
          type: 'save',
          run: (await run()).id,
          answer: notice,
          forAllJobs,
          profile: { noticePeriod: 'one_month' },
        },
        { tabId },
      );

    it('are kept for this job, for all jobs only when the page says so, and say which profile facts filled', async () => {
      await start();
      await page();
      expect(await save(false)).toEqual({ forAllJobs: false, profile: ['noticePeriod'] });
      expect(await save(true)).toEqual({ forAllJobs: true, profile: ['noticePeriod'] });
      expect(sent.map((one) => one.body)).toEqual([
        { forAllJobs: [], forThisJob: [notice], profile: { noticePeriod: 'one_month' } },
        { forAllJobs: [notice], forThisJob: [notice], profile: { noticePeriod: 'one_month' } },
      ]);
    });

    it('Undo takes one back at Joblify, and says whether it could', async () => {
      await start();
      await page();
      const undo: UndoAnswer = { ...notice, before: { forThisJob: null } };
      const id = (await run()).id;
      expect(await fills.message({ type: 'undo', run: id, undo }, { tabId: tab() })).toBe(true);
      expect(sent).toEqual([{ path: 'jobs/1/answers/undo', body: undo }]);
      down = true;
      expect(await fills.message({ type: 'undo', run: id, undo }, { tabId: tab() })).toBe(false);
    });

    it('one Joblify could not keep is said to be not saved, and only the form’s own tab may save', async () => {
      await start();
      await page();
      expect(await save(false, 999)).toBeNull();
      down = true;
      expect(await save(false)).toBeNull();
    });

    it('ones the page left in its note as it went away (a submit, a closed page) are saved by the worker', async () => {
      await start();
      await page();
      const why = { question: 'Why us?', answer: 'I use your product.' };
      const left = [
        { answer: notice, forAllJobs: false, profile: { noticePeriod: 'one_month' as const } },
        { answer: why, forAllJobs: false },
      ];
      await note({ clickedAt: now, unsaved: left });
      const id = (await run()).id;
      await fills.saveLeft(id);
      expect(sent.map((one) => one.body)).toEqual([
        { forAllJobs: [], forThisJob: [notice], profile: { noticePeriod: 'one_month' } },
        { forAllJobs: [], forThisJob: [why] },
      ]);
      expect(await runs.note(id)).toMatchObject({ clickedAt: now, unsaved: [] });
      // Saved once: a second call finds nothing left.
      await fills.saveLeft(id);
      expect(sent).toHaveLength(2);
    });

    it('ones Joblify could not take stay in the note for the next try', async () => {
      await start();
      await page();
      const left = [{ answer: notice, forAllJobs: true }];
      await note({ unsaved: left });
      down = true;
      const id = (await run()).id;
      await fills.saveLeft(id);
      expect((await runs.note(id)).unsaved).toEqual(left);
    });

    it('ones the page left as its tab was closed are saved before the run is forgotten', async () => {
      await start();
      await page();
      await note({ unsaved: [{ answer: notice, forAllJobs: false }] });
      await fills.tabClosed(tab());
      expect(sent.map((one) => one.body)).toEqual([{ forAllJobs: [], forThisJob: [notice] }]);
      expect(session.kept.size).toBe(0);
    });

    it('a closed tab leaves nothing to save: the run is forgotten', async () => {
      await start();
      await page();
      await fills.tabClosed(tab());
      expect(chrome.notices.size).toBe(0);
      expect(session.kept.size).toBe(0);
    });
  });
});
