import { type AutofillPlan, questionKey } from '@jobfily/shared';
import type { Answers, ToWorker } from '../fill/messages';
import { fromBase64 } from '../fill/base64';
import { noteKey, runKey, type SessionStore } from '../fill/keys';
import { hasOffer, NO_NOTE } from '../fill/run';
import type { Note, Run } from '../fill/stored';
import type { PageResult, Site } from '../form/types';
import { pageKey, type walkForm } from '../form/walk';
import { Bar } from './bar';
import { keptText } from '../fill/words';
import { holdSubmitsBut } from './hold';
import { answerKey, merge, toSave, TypedAnswers } from './typed';

export interface PageStore extends SessionStore {
  /** Calls back with the new value (undefined when removed) of every change. */
  onChange(listener: (key: string, value: unknown) => void, signal: AbortSignal): void;
}

export interface FormPageParts {
  site: Site;
  walk: typeof walkForm;
  send<M extends ToWorker>(message: M): Promise<Answers[M['type']] | null>;
  store: PageStore;
  now(): number;
}

/** Progress is told this often at most. */
const PROGRESS_EVERY_MS = 5_000;
/** After the page has loaded, its scripts take it over, or lead on to another page, within this. */
const STANDS_AFTER_MS = 1_000;
/** A page that still loads by then (a slow picture) is taken for loaded. */
const LOADED_WITHIN_MS = 10_000;
/** The user stopped typing. */
const TYPED_PAUSE_MS = 800;

/**
 * One page of a run's tab. It fills when the run says so, shows the bar, and watches what the user
 * does: the answers they type, and their own click on the submit button. The run in storage is the
 * one truth: the bar follows every change of it, and a run started anew ends this page's part.
 */
export class FormPage {
  private note: Note = NO_NOTE;
  private filled = 0;
  private stopFill: AbortController | null = null;
  private last: PageResult | null = null;
  private typed: TypedAnswers | null = null;
  private known: AutofillPlan['savedAnswers'] = [];
  private said = '';
  private readonly ends = new AbortController();
  private readonly bar: Bar;
  /**
   * Whether the page is done putting itself together. A site that takes over the page its server sent
   * (React's hydration) draws all of it anew when it finds something added, so the bar waits.
   */
  private stands = false;
  private readonly stood: Promise<void>;
  private pause: ReturnType<typeof setTimeout> | undefined;

  private constructor(
    private run: Run,
    private readonly parts: FormPageParts,
  ) {
    const { site } = parts;
    this.stood = standing(this.ends.signal);
    this.bar = new Bar(
      {
        goTo: (id) => this.goTo(id),
        continueFilling: () => {
          // The user says go on: a page they came back to may be left again.
          this.keep({ walked: [] });
          void this.send({ type: 'continue', run: this.run.id });
        },
        openOffer: () => this.keep({ ready: true }),
        changeOffer: (typed) => this.keep({ typed }),
        save: () => void this.save(),
        dismissOffer: () => this.settle(''),
        wentThrough: (yes) => void this.wentThrough(yes),
      },
      () => [site.submit(), site.next()],
    );
  }

  /** Null when this tab belongs to no run. */
  static async open(parts: FormPageParts): Promise<FormPage | null> {
    const run = await parts.send({ type: 'hello' });
    if (!run) return null;
    const page = new FormPage(run, parts);
    await page.begin();
    return page;
  }

  private async begin(): Promise<void> {
    const { store } = this.parts;
    const key = noteKey(this.run.id);
    this.note = ((await store.get(key))[key] as Note | undefined) ?? NO_NOTE;
    const { signal } = this.ends;
    store.onChange((changed, value) => {
      if (changed === runKey(this.run.jobId)) this.follow((value as Run | undefined) ?? null);
    }, signal);
    const listen = { capture: true, signal };
    document.addEventListener('click', (event) => this.clicked(event), listen);
    for (const type of ['input', 'change', 'click', 'keyup'])
      document.addEventListener(type, (event) => this.didSomething(event), listen);
    if (this.note.clickedAt !== null) this.watchSuccess();
    void this.stood.then(() => this.showFromNow());
    this.follow(this.run);
  }

  private showFromNow(): void {
    if (this.stands) return;
    this.stands = true;
    this.show();
  }

  /** The run as it is now in storage. */
  private follow(run: Run | null): void {
    if (run?.id !== this.run.id) return this.end();
    this.run = run;
    if (run.state !== 'filling') this.fillOver(this.stopFill);
    else if (run.attempt > this.filled) void this.fill(run.attempt);
    this.show();
  }

  private end(): void {
    this.ends.abort();
    this.stopFill?.abort();
    clearTimeout(this.pause);
    this.bar.remove();
  }

  private async fill(attempt: number): Promise<void> {
    this.filled = attempt;
    this.stopFill?.abort();
    const stop = (this.stopFill = new AbortController());
    const run = this.run.id;
    const { signal } = stop;
    this.said = '';
    try {
      const material = await this.send({ type: 'material', run });
      if (signal.aborted) return;
      if (!material) throw new Error('Jobfily did not give what to fill with');
      const { plan, resume } = material;
      this.known = [...plan.savedAnswers, ...plan.jobAnswers];
      holdSubmitsBut(() => this.parts.site.next(), signal);
      let told = this.parts.now();
      await this.parts.walk(
        this.parts.site,
        plan,
        resume && { fileName: resume.fileName, bytes: fromBase64(resume.base64) },
        {
          signal,
          walked: this.note.walked,
          progress: () => {
            this.showFromNow();
            if (this.parts.now() - told < PROGRESS_EVERY_MS) return;
            told = this.parts.now();
            void this.send({ type: 'progress', run });
          },
          page: async (result, goingOn) => {
            // A page that only leads on to the form has none either, and is gone in a moment.
            if (result.page === 'no_form') await this.stood;
            if (signal.aborted) return;
            this.stands = true;
            this.last = result;
            // Before the bar says so: the user may start typing at once.
            if (goingOn) this.keep({ walked: [...this.note.walked, pageKey(result)] });
            else this.fillOver(stop);
            await this.send({ type: 'page', run, result, goingOn });
          },
        },
      );
    } catch {
      if (!signal.aborted) await this.send({ type: 'broken', run });
    } finally {
      this.fillOver(stop);
      this.show();
    }
  }

  /** From here on, what comes into an empty field is the user's. */
  private fillOver(fill: AbortController | null): void {
    if (fill === null || fill !== this.stopFill) return;
    this.stopFill = null;
    fill.abort();
    this.watchTyping();
  }

  private watchTyping(): void {
    if (this.ends.signal.aborted) return;
    this.typed = new TypedAnswers(this.parts.site, this.run.company, this.known, this.typed);
  }

  private didSomething(event: Event): void {
    if (this.stopFill !== null || !this.typed?.notice(event)) return;
    clearTimeout(this.pause);
    this.pause = setTimeout(() => this.collect(), TYPED_PAUSE_MS);
  }

  /** Writes down what the user typed so far; when nothing the form insists on is left, offers it. */
  private collect(clickedAt?: number): void {
    const { typed } = this;
    const onPage = new Set(this.parts.site.fields().map((f) => questionKey(f.question)));
    const now = typed
      ? merge(this.note.typed, typed.now(), onPage, this.note.settled)
      : this.note.typed;
    const ready = this.note.ready || (now.length > 0 && typed?.allRequiredAnswered() === true);
    this.keep({ typed: now, ready, ...(clickedAt !== undefined && { clickedAt }) });
  }

  /** Writes the note at once: the page may be gone a moment later. */
  private keep(change: Partial<Note>): void {
    this.note = { ...this.note, ...change };
    void this.parts.store.set({ [noteKey(this.run.id)]: this.note });
    this.show();
  }

  private clicked(event: Event): void {
    const submit = this.parts.site.submit();
    if (!event.isTrusted || !submit || !event.composedPath().includes(submit)) return;
    clearTimeout(this.pause);
    this.collect(this.parts.now());
    this.watchSuccess();
  }

  private watching = false;
  /** Only after the user's submit click: the site's success page, here or where the click led. */
  private watchSuccess(): void {
    if (this.watching) return;
    this.watching = true;
    let waiting = false;
    const look = () => {
      waiting = false;
      if (this.note.clickedAt === null || !this.parts.site.submitted()) return;
      changes.disconnect();
      void this.send({ type: 'applied', run: this.run.id });
    };
    const changes = new MutationObserver(() => {
      if (!waiting) setTimeout(look, 100);
      waiting = true;
    });
    changes.observe(document, { childList: true, subtree: true, attributes: true });
    this.ends.signal.addEventListener('abort', () => changes.disconnect());
    look();
  }

  private async wentThrough(yes: boolean): Promise<void> {
    const run = this.run.id;
    if (!yes) {
      this.keep({ clickedAt: null });
      await this.send({ type: 'not_applied', run });
    } else if (!(await this.send({ type: 'applied', run }))) {
      this.said = 'Could not reach Jobfily. Try again.';
      this.show();
    }
  }

  private async save(): Promise<void> {
    const answers = toSave(this.note.typed);
    const kept = await this.send({ type: 'save', run: this.run.id, answers });
    if (kept) return this.settle(keptText(kept));
    this.said = 'Could not save. Try again.';
    this.show();
  }

  /** The offer is dealt with: none of these answers is offered again. */
  private settle(said: string): void {
    this.said = said;
    this.keep({
      typed: [],
      ready: false,
      settled: [...this.note.settled, ...this.note.typed.map(answerKey)],
    });
    void this.send({ type: 'settled', run: this.run.id });
  }

  /** Scrolls to a question and marks it for a moment. No focus: some sites act on it. */
  private goTo(id: string): void {
    const element = this.parts.site.fields().find((field) => field.id === id)?.element;
    if (!element) return;
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({ block: 'center', behavior: calm ? 'instant' : 'smooth' });
    element.animate(
      [
        { outline: '3px solid #2447c5', outlineOffset: '4px' },
        { outline: '3px solid transparent', outlineOffset: '4px' },
      ],
      { duration: 2500, easing: 'ease-in' },
    );
  }

  private show(): void {
    if (this.ends.signal.aborted || !this.stands) return;
    const { run, note } = this;
    const offering = hasOffer(note);
    // A later page with nothing to say or ask stays as it is.
    if (run.state === 'filled' && !this.last && !offering && !run.asking && !run.applied)
      return this.bar.hide();
    this.bar.show({ run, left: this.stillEmpty(), typed: note.typed, offering, said: this.said });
  }

  private stillEmpty(): PageResult['needsYou'] {
    if (!this.last || this.stopFill) return [];
    const fields = new Map(this.parts.site.fields().map((field) => [field.id, field]));
    return this.last.needsYou.filter((need) => {
      const field = fields.get(need.id);
      return field !== undefined && this.parts.site.read(field).length === 0;
    });
  }

  private send<M extends ToWorker>(message: M): Promise<Answers[M['type']] | null> {
    return this.parts.send(message);
  }
}

/** Once the page has loaded and stood for a moment. */
async function standing(signal: AbortSignal): Promise<void> {
  await new Promise<void>((loaded) => {
    if (document.readyState === 'complete') return loaded();
    addEventListener('load', () => loaded(), { once: true, signal });
    setTimeout(loaded, LOADED_WITHIN_MS);
  });
  await new Promise((resolve) => setTimeout(resolve, STANDS_AFTER_MS));
}
