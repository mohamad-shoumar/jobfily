import type { AutofillFailure, AutofillPlan, ExtensionAutofill } from '@jobfily/shared';
import { type JobfilyApi, NotConnected, Refused } from '../api';
import type { Browser } from './browser';
import { type Answers, type Kept, type Material, type ToWorker } from './messages';
import { toBase64 } from './base64';
import {
  afterPage,
  cleanQuestions,
  fail,
  FILL_LIMIT_MS,
  hasOffer,
  isFilling,
  newRun,
  refill,
  SENT_LIMIT_MS,
  toReport,
} from './run';
import { alone, type Runs } from './runs';
import type { Run } from './stored';
import { jobName, offerTitle, WENT_THROUGH, words } from './words';

/** A long page says it is still at work this often: Jobfily calls a run silent for 2 minutes failed. */
const REPORT_EVERY_MS = 45_000;
/** What Jobfily could not be told is told again after this long: the shortest alarm Chrome gives. */
const TELL_AGAIN_MS = 30_000;

const FILL = 'fill:';
const TELL = 'tell:';
const SENT = 'sent:';
const ASK = 'ask:';

/** Where the click came from: the form opens beside it. */
export interface Beside {
  windowId: number;
  index: number;
}

interface Prepared {
  plan: Promise<AutofillPlan>;
  resume: Promise<Uint8Array | null>;
}

/**
 * Runs every Autofill from the service worker. Chrome stops the worker whenever it is idle, so each
 * method reads the run from storage, and what is kept here only saves asking again.
 */
export class Fills {
  private readonly prepared = new Map<string, Prepared>();

  constructor(
    private readonly runs: Runs,
    private readonly api: JobfilyApi,
    private readonly browser: Browser,
    private readonly formAddress: (job: AutofillPlan['job']) => string,
    private readonly now: () => number,
  ) {}

  /**
   * Starts a job's fill, from nothing, for the account signed in on the page that asks. The form opens
   * after the answer.
   */
  async start(
    jobId: string,
    email: string,
    beside?: Beside,
  ): Promise<{ result: ExtensionAutofill['result']; done: Promise<unknown> }> {
    const asked = this.get(jobId);
    const refused = await asked.plan.then(
      (plan) => (plan.email === email ? null : 'not_connected'),
      (error) => (error instanceof NotConnected ? 'not_connected' : 'failed'),
    );
    if (refused) return { result: refused, done: Promise.resolve() };
    let busy = false;
    let before: Run | null = null;
    const run = await this.runs.put(jobId, (old) => {
      busy = old !== null && isFilling(old, this.now());
      if (busy) return old!;
      before = old;
      return newRun(crypto.randomUUID(), jobId, this.now());
    });
    if (busy) {
      if (run.tabId !== null) await this.browser.front(run.tabId);
      return { result: 'already_filling', done: Promise.resolve() };
    }
    await this.browser.alarm(FILL + run.id, run.deadline);
    if (before) await this.leave(before);
    this.prepared.set(run.id, asked);
    return { result: 'started', done: this.open(run, beside) };
  }

  private async open(run: Run, beside?: Beside): Promise<unknown> {
    // Told at once, before anything can fail: only a fill's start puts the job on the tracker.
    const told = this.report(run.id);
    let job: AutofillPlan['job'];
    try {
      ({ job } = await this.prepare(run).plan);
    } catch {
      return this.failed(run.id, 'unexpected');
    }
    await this.runs.change(run.id, (r) => ({ ...r, title: job.title, company: job.company }));
    if (job.status === 'closed') return this.failed(run.id, 'job_closed');
    let tabId: number;
    try {
      tabId = await this.browser.openTab(this.formAddress(job), beside);
    } catch {
      return this.failed(run.id, 'unexpected');
    }
    await this.runs.change(run.id, (r) => ({ ...r, tabId }));
    // The tab may have loaded before its id was written down.
    await Promise.all([this.pageLoaded(tabId), told]);
  }

  /** A page opened in some tab: ours gets the content script, which then asks what to do (hello). */
  async pageLoaded(tabId: number): Promise<void> {
    const run = await this.runs.byTab(tabId);
    if (!run) return;
    const put = await this.browser.inject(tabId);
    if (run.state !== 'filling') {
      // The submit click led to a site the bar may not show on.
      if (put === 'no_access') await this.offerByNotice(run);
      return;
    }
    if (put === 'no_access') await this.failed(run.id, 'no_access');
    if (put === 'broken') await this.failed(run.id, 'unexpected');
  }

  /** Every message from a form's page or the options page. Null to one that may not send it. */
  async message<M extends ToWorker>(
    message: M,
    from: { tabId: number | null },
  ): Promise<Answers[M['type']] | null> {
    return (await this.answer(message, from)) as Answers[M['type']] | null;
  }

  private async answer(message: ToWorker, { tabId }: { tabId: number | null }): Promise<unknown> {
    if (message.type === 'hello') return tabId === null ? null : this.hello(tabId);
    const run = await this.runs.byId(message.run);
    if (!run || (tabId !== null && run.tabId !== tabId)) return null;
    switch (message.type) {
      case 'material':
        return tabId !== null && run.state === 'filling' ? this.material(run) : null;
      case 'progress':
        return this.progress(run);
      case 'page':
        return this.page(run, message);
      case 'broken':
        return run.state === 'filling' ? this.failed(run.id, 'unexpected') : null;
      case 'continue':
        return this.resume(run.id);
      case 'applied':
        return this.applied(run);
      case 'not_applied':
        return this.notApplied(run, tabId !== null);
      case 'save':
        return this.save(run, message.answers);
      case 'settled':
        return this.forgetWhenDone(run.id);
    }
  }

  /**
   * The run a page belongs to. A page that follows one Autofill filled is filled too: the form's next
   * page, or the form behind a check the user just passed. Not after the user's submit click.
   */
  private async hello(tabId: number): Promise<Run | null> {
    const run = await this.runs.byTab(tabId);
    if (!run) return null;
    const goesOn = run.state === 'needs_check' || (run.state === 'filled' && run.hasNext);
    if (!goesOn || run.applied || (await this.runs.note(run.id)).clickedAt !== null) return run;
    return this.resume(run.id);
  }

  private async resume(runId: string): Promise<Run | null> {
    const run = await this.runs.change(runId, (r) => refill(r, this.now()));
    if (!run) return null;
    this.browser.clearNotice(run.id);
    await this.browser.alarm(FILL + run.id, run.deadline);
    await this.report(run.id);
    return run;
  }

  /** Continue filling, from a notification: the page may have lost its script (Chrome was updated). */
  async continueFilling(runId: string): Promise<void> {
    const run = await this.resume(runId);
    if (run?.tabId == null) return;
    await this.browser.front(run.tabId);
    await this.browser.inject(run.tabId);
  }

  private async material(run: Run): Promise<Material | null> {
    const { plan, resume } = this.prepare(run);
    try {
      const given = await plan;
      const bytes = given.resume && (await resume.catch(() => null));
      return {
        plan: given,
        resume: bytes ? { fileName: given.resume!.fileName, base64: toBase64(bytes) } : null,
      };
    } catch {
      this.prepared.delete(run.id);
      return null;
    }
  }

  /** Asks for the plan and the CV at once, and once per fill while the worker lives. */
  private prepare(run: Run): Prepared {
    const known = this.prepared.get(run.id);
    if (known) return known;
    const asked = this.get(run.jobId);
    this.prepared.set(run.id, asked);
    return asked;
  }

  private get(jobId: string): Prepared {
    const asked = { plan: this.api.plan(jobId), resume: this.api.resume() };
    // Whoever awaits them handles the failure; one nobody awaits is not an error.
    asked.plan.catch(() => {});
    asked.resume.catch(() => {});
    return asked;
  }

  private async progress(run: Run): Promise<null> {
    const now = this.now();
    const changed = await this.runs.change(run.id, (r) =>
      r.state === 'filling' ? { ...r, deadline: now + FILL_LIMIT_MS } : r,
    );
    if (changed?.state !== 'filling') return null;
    await this.browser.alarm(FILL + run.id, changed.deadline);
    if (now - changed.reportedAt > REPORT_EVERY_MS) await this.report(run.id);
    return null;
  }

  private async page(
    run: Run,
    { result, goingOn }: Extract<ToWorker, { type: 'page' }>,
  ): Promise<null> {
    // Too late: it timed out, or was started again.
    if (run.state !== 'filling') return null;
    const origin = run.tabId === null ? '' : await this.browser.originOf(run.tabId);
    const questions = cleanQuestions(result.questions);
    const changed = await this.runs.change(run.id, (r) =>
      afterPage(r, { ...result, questions }, { origin, goingOn, now: this.now() }),
    );
    if (!changed) return null;
    if (changed.state === 'filling') {
      await this.browser.alarm(FILL + run.id, changed.deadline);
      await this.report(run.id);
    } else await this.ended(changed);
    return null;
  }

  private async failed(runId: string, failure: AutofillFailure): Promise<null> {
    const run = await this.runs.change(runId, (r) => fail(r, failure));
    if (run) await this.ended(run);
    return null;
  }

  /** The fill is over, or waits for the user: Jobfily knows, and the form comes to the front. */
  private async ended(run: Run): Promise<void> {
    this.prepared.delete(run.id);
    this.browser.clearAlarm(FILL + run.id);
    const { title, next } = words(run);
    await Promise.all([
      this.report(run.id),
      run.tabId !== null && this.bringToFront(run.tabId),
      this.browser.notice(run.id, {
        title,
        message: `${jobName(run)}. ${next}`,
        ...(run.state === 'needs_check' && { buttons: ['Continue filling'] }),
        ...(run.failure === 'no_access' && { buttons: ['Open options'] }),
      }),
    ]);
    if (run.tabId === null) await this.forgetWhenDone(run.id);
  }

  /** Not while the user is at work on another form Jobfily filled: the notification tells them. */
  private async bringToFront(tabId: number): Promise<void> {
    const active = await this.browser.activeTab();
    const other = active === null || active === tabId ? null : await this.runs.byTab(active);
    if (other === null || other.applied) await this.browser.front(tabId);
  }

  /** Reports of one run go one after another, each with the run as it is then. */
  private report(runId: string): Promise<void> {
    return alone(`report-${runId}`, async () => {
      for (let tries = 2; tries > 0; tries--) {
        const run = await this.runs.change(runId, (r) => ({ ...r, reportedAt: this.now() }));
        if (!run) return;
        try {
          await this.api.report(run.jobId, toReport(run));
          return this.browser.tellPages();
        } catch (error) {
          if (error instanceof NotConnected || error instanceof Refused) return;
        }
      }
      // The fill goes on without it.
      await this.browser.alarm(TELL + runId, this.now() + TELL_AGAIN_MS);
    });
  }

  /** The user clicked the form's submit button (the page wrote it in its note). */
  async submitClicked(runId: string): Promise<void> {
    const { clickedAt } = await this.runs.note(runId);
    if (clickedAt === null) return;
    const run = await this.runs.change(runId, (r) => (r.asking ? { ...r, asking: false } : r));
    if (!run || run.applied) return;
    this.browser.clearNotice(runId);
    await this.browser.alarm(SENT + runId, clickedAt + SENT_LIMIT_MS);
  }

  async alarm(name: string): Promise<void> {
    if (name.startsWith(FILL)) {
      const run = await this.runs.byId(name.slice(FILL.length));
      if (run?.state !== 'filling') return;
      if (isFilling(run, this.now())) await this.browser.alarm(name, run.deadline);
      else await this.failed(run.id, 'timed_out');
    }
    if (name.startsWith(TELL)) await this.report(name.slice(TELL.length));
    if (name.startsWith(SENT)) await this.ask(name.slice(SENT.length));
  }

  /** The submit click led to no success page: only the user knows. */
  private async ask(runId: string): Promise<void> {
    const { clickedAt } = await this.runs.note(runId);
    if (clickedAt === null) return;
    const run = await this.runs.change(runId, (r) => (r.applied ? r : { ...r, asking: true }));
    if (!run?.asking) return;
    // The page shows the question itself, when it can.
    if (run.tabId !== null && (await this.browser.inject(run.tabId)) === 'in') return;
    await this.browser.notice(ASK + runId, {
      title: WENT_THROUGH,
      message: `Your application: ${jobName(run)}`,
      buttons: ['Yes', 'No'],
      stays: true,
    });
  }

  /** Only from the site's success page after the user's own click, or the user's Yes. */
  private async applied(run: Run): Promise<boolean> {
    if (run.applied) return true;
    // A page that never saw a submit click cannot say so.
    if ((await this.runs.note(run.id)).clickedAt === null) return false;
    this.browser.clearAlarm(SENT + run.id);
    this.browser.clearNotice(ASK + run.id);
    try {
      await this.api.applied(run.jobId);
      this.browser.tellPages();
    } catch {
      await this.runs.change(run.id, (r) => ({ ...r, asking: true }));
      return false;
    }
    await this.runs.change(run.id, (r) => ({ ...r, applied: true, asking: false }));
    await this.forgetWhenDone(run.id);
    return true;
  }

  private async notApplied(run: Run, pageSaysSo = false): Promise<null> {
    this.browser.clearAlarm(SENT + run.id);
    this.browser.clearNotice(ASK + run.id);
    // Only this click is taken back: the answers typed there are still offered. A page that says so
    // has changed its note itself.
    if (!pageSaysSo) {
      const note = await this.runs.note(run.id);
      await this.runs.keepNote(run.id, { ...note, clickedAt: null, ready: true });
    }
    await this.runs.change(run.id, (r) => ({ ...r, asking: false }));
    await this.forgetWhenDone(run.id);
    return null;
  }

  private async save(
    run: Run,
    answers: Extract<ToWorker, { type: 'save' }>['answers'],
  ): Promise<Kept | null> {
    try {
      const { forAllJobs, forThisJob } = await this.api.save(run.jobId, answers);
      return {
        saved: forAllJobs.saved.length + forThisJob.saved.length,
        refused: forAllJobs.refused.length + forThisJob.refused.length,
      };
    } catch {
      return null;
    }
  }

  async tabClosed(tabId: number): Promise<void> {
    const run = await this.runs.byTab(tabId);
    if (!run) return;
    await this.runs.change(run.id, (r) => ({ ...r, tabId: null }));
    if (run.state === 'filling' || run.state === 'needs_check') {
      await this.failed(run.id, 'tab_closed');
      return;
    }
    this.browser.clearNotice(run.id);
    const note = await this.runs.note(run.id);
    if (note.clickedAt !== null && !run.applied) {
      this.browser.clearAlarm(SENT + run.id);
      await this.ask(run.id);
    } else await this.offerByNotice(run);
    await this.forgetWhenDone(run.id);
  }

  private async offerByNotice(run: Run): Promise<void> {
    const note = await this.runs.note(run.id);
    if (!hasOffer(note)) return;
    await this.browser.notice(ASK + run.id, {
      title: offerTitle(note.typed.length),
      message: `You typed them for ${jobName(run)}.`,
      buttons: ['Choose'],
      stays: true,
    });
  }

  async noticeClicked(id: string, button: number | null): Promise<void> {
    const run = await this.runs.byId(id.replace(ASK, ''));
    this.browser.clearNotice(id);
    if (!run) return;
    if (id.startsWith(ASK)) {
      if (run.asking && button === 0) await this.applied(run);
      else if (run.asking && button === 1) await this.notApplied(run);
      // What is still open (the answers to save, or the question itself) is on the options page.
      if (await this.runs.byId(run.id)) await this.browser.openOptions();
    } else if (run.failure === 'no_access') await this.browser.openOptions();
    else if (button === 0) await this.continueFilling(run.id);
    else if (run.tabId !== null) await this.browser.front(run.tabId);
  }

  /** A run whose tab is gone stays only while something is asked of the user. */
  private async forgetWhenDone(runId: string): Promise<null> {
    const run = await this.runs.byId(runId);
    if (run && run.tabId === null && !run.asking && !hasOffer(await this.runs.note(runId))) {
      this.browser.clearNotice(ASK + runId);
      await this.runs.forget(run);
    }
    return null;
  }

  /** The account is disconnected, or another one connected: what was typed under it is not the next one's. */
  async forgetAll(): Promise<void> {
    for (const run of await this.runs.all()) await this.leave(run);
  }

  /** The job is started again: the old try's page and notices are left alone from here on. */
  private async leave(run: Run): Promise<void> {
    this.prepared.delete(run.id);
    for (const name of [FILL, SENT, TELL]) this.browser.clearAlarm(name + run.id);
    this.browser.clearNotice(run.id);
    this.browser.clearNotice(ASK + run.id);
    await this.runs.forget(run);
  }
}
