import type { AutofillFailure, AutofillPlan, ExtensionAutofill } from '@jobfily/shared';
import { type JobfilyApi, NotConnected, Refused } from '../api';
import type { Browser } from './browser';
import { type Answers, type Kept, type Material, type ToWorker } from './messages';
import { toBase64 } from './base64';
import type { PageResult } from '../form/types';
import {
  afterPage,
  cleanQuestions,
  fail,
  FILL_LIMIT_MS,
  isFilling,
  newRun,
  refill,
  SENT_LIMIT_MS,
  toReport,
} from './run';
import { type Place, placeOf, wentOn } from './place';
import { alone, type Runs } from './runs';
import type { Note, Run, ToSave } from './stored';
import { jobName, WENT_THROUGH, words } from './words';

const same = (one: ToSave, other: ToSave) => JSON.stringify(one) === JSON.stringify(other);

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
  /** Runs whose left answers are being saved: a change of the note while it goes is not a second. */
  private readonly savingLeft = new Set<string>();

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
    const open = (await this.runs.all()).find((run) => run.jobId === jobId);
    if (open && !isFilling(open, this.now()) && (await this.goBackTo(open)))
      return { result: 'started', done: Promise.resolve() };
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

  /**
   * Autofill on a job whose form is still open, or whose submit is not settled yet: goes on there
   * instead of starting over, which would lose what the user did. False when there is nothing left.
   */
  private async goBackTo(run: Run): Promise<boolean> {
    if (run.applied) return false;
    const note = await this.runs.note(run.id);
    if (note.clickedAt !== null) {
      if (run.tabId !== null) await this.browser.front(run.tabId);
      await this.ask(run.id);
      if (run.tabId === null) await this.browser.openOptions();
      await this.report(run.id);
      return true;
    }
    if (run.state === 'failed' || (await this.placeNow(run, note)) !== 'own') return false;
    await this.continueFilling(run.id);
    return true;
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
    await this.runs.change(run.id, (r) => ({
      ...r,
      title: job.title,
      company: job.company,
      posting: { ats: job.ats, externalId: job.externalId },
    }));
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
    if (put === 'no_access' && (run.begun || run.state !== 'filling')) await this.left(run);
    else if (put === 'no_access') await this.failed(run.id, 'no_access');
    else if (put === 'broken' && run.state === 'filling') await this.failed(run.id, 'unexpected');
  }

  /** The tab shows a page that is not the run's: nothing is said or asked there. */
  private async left(run: Run): Promise<void> {
    await this.runs.change(run.id, (r) => (r.away ? r : { ...r, away: true }));
    if (run.state === 'filling') await this.failed(run.id, 'tab_closed');
  }

  /** Chrome gave the tab another id (it had put it to sleep). */
  async tabReplaced(old: number, tabId: number): Promise<void> {
    const run = await this.runs.byTab(old);
    if (run) await this.runs.change(run.id, (r) => ({ ...r, tabId }));
  }

  /** What the page now in the run's tab is to the run. */
  private async placeNow(run: Run, note: Note, from = ''): Promise<Place | null> {
    if (run.tabId === null) return null;
    const url = await this.browser.addressOf(run.tabId);
    return placeOf(run, note, { url, from, now: this.now() });
  }

  /** Every message from a form's page or the options page. Null to one that may not send it. */
  async message<M extends ToWorker>(
    message: M,
    from: { tabId: number | null },
  ): Promise<Answers[M['type']] | null> {
    return (await this.answer(message, from)) as Answers[M['type']] | null;
  }

  private async answer(message: ToWorker, { tabId }: { tabId: number | null }): Promise<unknown> {
    if (message.type === 'hello') return tabId === null ? null : this.hello(tabId, message.from);
    const run = await this.runs.byId(message.run);
    if (!run || (tabId !== null && run.tabId !== tabId)) return null;
    switch (message.type) {
      case 'material':
        return tabId !== null && run.state === 'filling' ? this.material(run) : null;
      case 'progress':
        return this.progress(run);
      case 'page':
        return this.page(run, message.result);
      case 'left':
        return run.state === 'filling' ? this.failed(run.id, 'tab_closed') : null;
      case 'broken':
        return run.state === 'filling' ? this.failed(run.id, 'unexpected') : null;
      case 'continue':
        return this.goOn(run);
      case 'applied':
        return this.applied(run, tabId === null || message.said === true);
      case 'not_applied':
        return this.notApplied(run, tabId !== null);
      case 'save':
        return this.save(run, message);
      case 'undo':
        return this.undo(run, message.undo);
    }
  }

  /**
   * The run a page belongs to, when it does. The form's page that the user's click in the form led
   * to is filled too, and so is the form behind a check they just passed; not after a submit click.
   */
  private async hello(tabId: number, from: string): Promise<Answers['hello']> {
    const run = await this.runs.byTab(tabId);
    if (!run) return null;
    const note = await this.runs.note(run.id);
    const url = await this.browser.addressOf(tabId);
    const place = placeOf(run, note, { url, from, now: this.now() });
    if (place === null) {
      await this.left(run);
      return null;
    }
    if (place !== 'own') return { run, place };
    const here = await this.runs.change(run.id, (r) => ({ ...r, form: url, away: false }));
    const goesOn =
      run.state === 'needs_check' || (run.state === 'filled' && wentOn(note, this.now()));
    const asIs = !goesOn || run.applied || note.clickedAt !== null || note.denied;
    const now = asIs ? here : await this.resume(run.id);
    return now && { run: now, place };
  }

  /** The user says go on, on the page in front of them. On another job's form that is not this run. */
  private async goOn(run: Run): Promise<null> {
    const place = await this.placeNow(run, await this.runs.note(run.id));
    if (place !== 'own' && place !== 'ask') return null;
    const form = await this.browser.addressOf(run.tabId!);
    await this.runs.change(run.id, (r) => ({ ...r, form, away: false }));
    await this.resume(run.id);
    return null;
  }

  private async resume(runId: string): Promise<Run | null> {
    await this.forgetClick(runId);
    const run = await this.runs.change(runId, (r) => refill(r, this.now()));
    if (!run) return null;
    this.browser.clearNotice(run.id);
    await this.browser.alarm(FILL + run.id, run.deadline);
    await this.report(run.id);
    return run;
  }

  /** Continue filling, from a notification: the page may have lost its script (Chrome was updated). */
  async continueFilling(runId: string): Promise<void> {
    const run = await this.runs.byId(runId);
    if (run?.tabId == null) return;
    // Said without seeing the page, so not where only the user can tell that it is the form.
    if ((await this.placeNow(run, await this.runs.note(runId))) === 'own') await this.goOn(run);
    await this.browser.front(run.tabId);
    await this.browser.inject(run.tabId);
  }

  private async material(run: Run): Promise<Material | null> {
    if ((await this.placeNow(run, await this.runs.note(run.id))) !== 'own') return null;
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
      r.state === 'filling' ? { ...r, begun: true, deadline: now + FILL_LIMIT_MS } : r,
    );
    if (changed?.state !== 'filling') return null;
    await this.browser.alarm(FILL + run.id, changed.deadline);
    if (now - changed.reportedAt > REPORT_EVERY_MS) await this.report(run.id);
    return null;
  }

  private async page(run: Run, result: PageResult): Promise<null> {
    // Too late: it timed out, or was started again.
    if (run.state !== 'filling' || run.tabId === null) return null;
    const url = await this.browser.addressOf(run.tabId);
    const questions = cleanQuestions(result.questions);
    const origin = URL.canParse(url) ? new URL(url).origin : '';
    const changed = await this.runs.change(run.id, (r) => ({
      ...afterPage(r, { ...result, questions }, origin),
      begun: r.begun || result.page === 'form',
      // The site may have changed the address of its page meanwhile.
      form: r.form?.startsWith(`${origin}/`) ? url : r.form,
    }));
    if (!changed) return null;
    if (result.page === 'submitted' && changed.state === 'filled') return this.sentByNext(changed);
    await this.ended(changed);
    return null;
  }

  /** The button called Next or Continue, which the user pressed, was the one that sends the form. */
  private async sentByNext(run: Run): Promise<null> {
    this.browser.clearAlarm(FILL + run.id);
    await this.runs.keepNote(run.id, { ...(await this.runs.note(run.id)), clickedAt: this.now() });
    await this.report(run.id);
    await this.applied(run, false);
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
    if (run.tabId !== null && !run.away && (await this.browser.inject(run.tabId)) === 'in') return;
    await this.browser.notice(ASK + runId, {
      title: WENT_THROUGH,
      message: `Your application: ${jobName(run)}`,
      buttons: ['Yes', 'No'],
      stays: true,
    });
  }

  /** Only from the success page of the run's own form after the user's own click, or the user's Yes. */
  private async applied(run: Run, said: boolean): Promise<boolean> {
    if (run.applied) return true;
    const note = await this.runs.note(run.id);
    // A page that never saw a submit click cannot say so.
    if (note.clickedAt === null && !note.denied) return false;
    if (!said && (await this.placeNow(run, note)) !== 'own') return false;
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
    // Only this click is taken back. A page that says so has changed its note itself.
    if (!pageSaysSo) await this.forgetClick(run.id);
    await this.runs.change(run.id, (r) => ({ ...r, asking: false }));
    await this.forgetWhenDone(run.id);
    return null;
  }

  private async forgetClick(runId: string): Promise<void> {
    const note = await this.runs.note(runId);
    if (note.clickedAt === null && note.wentAt === null) return;
    await this.runs.keepNote(runId, { ...note, clickedAt: null, wentAt: null });
  }

  /**
   * Saves the answers the page left in its note as it went away. Each is taken out once Jobfily has
   * it; one it could not take stays for the next try (the next change of the note, or of the page).
   */
  async saveLeft(runId: string): Promise<void> {
    if (this.savingLeft.has(runId)) return;
    this.savingLeft.add(runId);
    try {
      const run = await this.runs.byId(runId);
      const { unsaved } = await this.runs.note(runId);
      const kept: ToSave[] = [];
      if (run) for (const one of unsaved) if (await this.save(run, one)) kept.push(one);
      // A run forgotten meanwhile has no note to write again.
      if (kept.length === 0 || !(await this.runs.byId(runId))) return;
      const now = await this.runs.note(runId);
      const left = now.unsaved.filter((one) => !kept.some((k) => same(k, one)));
      await this.runs.keepNote(runId, { ...now, unsaved: left });
    } finally {
      this.savingLeft.delete(runId);
    }
  }

  /** An answer, always for this job; null when Jobfily did not keep it there. */
  private async save(run: Run, { answer, forAllJobs, profile }: ToSave): Promise<Kept | null> {
    try {
      const kept = await this.api.save(run.jobId, {
        forAllJobs: forAllJobs ? [answer] : [],
        forThisJob: [answer],
        ...(profile && { profile }),
      });
      if (kept.forThisJob.saved.length === 0) return null;
      return { forAllJobs: kept.forAllJobs.saved.length > 0, profile: kept.profile };
    } catch {
      return null;
    }
  }

  private async undo(
    run: Run,
    undo: Extract<ToWorker, { type: 'undo' }>['undo'],
  ): Promise<boolean> {
    try {
      await this.api.undo(run.jobId, undo);
      return true;
    } catch {
      return false;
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
    // What the page left as it closed goes before the run may be forgotten.
    await this.saveLeft(run.id);
    const note = await this.runs.note(run.id);
    if (note.clickedAt !== null && !run.applied) {
      this.browser.clearAlarm(SENT + run.id);
      await this.ask(run.id);
    }
    await this.forgetWhenDone(run.id);
  }

  async noticeClicked(id: string, button: number | null): Promise<void> {
    const run = await this.runs.byId(id.replace(ASK, ''));
    this.browser.clearNotice(id);
    if (!run) return;
    if (id.startsWith(ASK)) {
      if (run.asking && button === 0) await this.applied(run, true);
      else if (run.asking && button === 1) await this.notApplied(run);
      // The question, while it is still open, is on the options page.
      if (await this.runs.byId(run.id)) await this.browser.openOptions();
    } else if (run.failure === 'no_access') await this.browser.openOptions();
    else if (button === 0) await this.continueFilling(run.id);
    else if (run.tabId !== null) await this.browser.front(run.tabId);
  }

  /** A run whose tab is gone stays only while something is asked of the user. */
  private async forgetWhenDone(runId: string): Promise<null> {
    const run = await this.runs.byId(runId);
    if (run && run.tabId === null && !run.asking) {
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
