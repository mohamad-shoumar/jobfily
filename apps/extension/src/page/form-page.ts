import { type AutofillPlan, questionKey } from '@jobfily/shared';
import type { Answers, ToWorker } from '../fill/messages';
import { fromBase64 } from '../fill/base64';
import { noteKey, runKey, type SessionStore } from '../fill/keys';
import { hasOffer, NO_NOTE } from '../fill/run';
import type { Note, Run } from '../fill/stored';
import type { PageResult, Site } from '../form/types';
import type { fillPage } from '../form/fill-page';
import { until } from '../form/wait';
import { type Place, placeOf } from '../fill/place';
import { postingOf } from '../sites/index';
import { Bar } from './bar';
import { isWritten } from './draft';
import { keptText } from '../fill/words';
import { holdSubmits } from './hold';
import { answerKey, merge, toSave, TypedAnswers } from './typed';

export interface PageStore extends SessionStore {
  /** Calls back with the new value (undefined when removed) of every change. */
  onChange(listener: (key: string, value: unknown) => void, signal: AbortSignal): void;
}

export interface FormPageParts {
  site: Site;
  fillPage: typeof fillPage;
  send<M extends ToWorker>(message: M): Promise<Answers[M['type']] | null>;
  store: PageStore;
  now(): number;
  /** The extension was updated or switched off under the page: nothing reaches it from here. */
  lost(): boolean;
}

/** Progress is told this often at most. */
const PROGRESS_EVERY_MS = 5_000;
/** After the page has loaded, its scripts take it over, or lead on to another page, within this. */
const STANDS_AFTER_MS = 1_000;
/** A page that still loads by then (a slow picture) is taken for loaded. */
const LOADED_WITHIN_MS = 10_000;
/** The browser checks a form within the click that submits it. */
const REFUSED_WITHIN_MS = 1_000;
/** The user stopped typing. */
const TYPED_PAUSE_MS = 800;
/** After the user's click on Next, the form's next page has this long to come in the same document. */
const NEXT_WITHIN_MS = 30_000;

const WAIT = 'Still filling. Go on or submit when it is done.';
const UPDATED =
  'What is filled stays. Check the form and submit it, then mark the job as applied in Jobfily.';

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
    private place: Place,
    private readonly parts: FormPageParts,
  ) {
    const { site } = parts;
    this.stood = standing(this.ends.signal);
    this.bar = new Bar(
      {
        goTo: (id) => this.goTo(id),
        continueFilling: () => {
          if (this.place === 'own') this.keep({ clickedAt: null });
          // Where the user says so, this page is the form.
          else this.place = 'own';
          void this.send({ type: 'continue', run: this.run.id });
        },
        openOffer: () => this.keep({ ready: true }),
        changeOffer: (typed) => this.keep({ typed }),
        save: () => void this.save(),
        dismissOffer: () => this.settle(''),
        wentThrough: (yes) => void this.wentThrough(yes),
      },
      () => [site.submit(), site.next()],
      () => openDialogOf(site) ?? document.documentElement,
    );
  }

  /** Null when this tab belongs to no run. */
  static async open(parts: FormPageParts): Promise<FormPage | null> {
    const hello = await parts.send({ type: 'hello', from: document.referrer });
    if (!hello) return null;
    const page = new FormPage(hello.run, hello.place, parts);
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
    document.addEventListener('invalid', () => this.refused(), listen);
    if (this.submitted()) this.watchSuccess();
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
    else if (run.attempt > this.filled && this.place !== 'ask') void this.fill(run.attempt);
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
      if (this.place === 'notice') return await this.readNotice(run, signal);
      const material = await this.send({ type: 'material', run });
      if (signal.aborted) return;
      if (!material) throw new Error('Jobfily did not give what to fill with');
      const { plan, resume } = material;
      this.known = [...plan.savedAnswers, ...plan.jobAnswers];
      holdSubmits(signal);
      // Told at the first answer too: from then on this page is the form, wherever the tab goes.
      let told = 0;
      const result = await this.parts.fillPage(
        this.parts.site,
        plan,
        resume && { fileName: resume.fileName, bytes: fromBase64(resume.base64) },
        {
          signal,
          now: this.parts.now,
          onProgress: () => {
            if (this.atAnotherPosting()) {
              stop.abort();
              return void this.send({ type: 'left', run });
            }
            this.showFromNow();
            if (this.parts.now() - told < PROGRESS_EVERY_MS) return;
            told = this.parts.now();
            void this.send({ type: 'progress', run });
          },
        },
      );
      // A page that only leads on to the form has none either, and is gone in a moment.
      if (result.page === 'no_form') await this.stood;
      if (signal.aborted) return;
      this.stands = true;
      this.last = result;
      // Before the bar says so: the user may start typing at once.
      this.fillOver(stop);
      await this.send({ type: 'page', run, result });
    } catch {
      if (!signal.aborted) await this.send({ type: 'broken', run });
    } finally {
      this.fillOver(stop);
      this.show();
    }
  }

  /** The page a closed job leads to: told what it says, with nothing asked to fill it with. */
  private async readNotice(run: string, signal: AbortSignal): Promise<void> {
    const kind = await this.parts.site.ready(signal);
    const page = kind === 'form' ? 'no_form' : kind;
    if (page === 'no_form') await this.stood;
    if (signal.aborted) return;
    const none = { filled: 0, total: 0, needsYou: [], questions: [], hasNext: false, steps: [] };
    await this.send({ type: 'page', run, result: { page, ...none } });
  }

  /** The site changed this page into another job's without opening a new one. */
  private atAnotherPosting(): boolean {
    const id = postingOf(new URL(location.href))?.id ?? null;
    return id !== null && id !== this.run.posting?.externalId;
  }

  /** Whether what the user does here is about the run's job. */
  private isOwn(): boolean {
    const here = { url: location.href, from: '', now: this.parts.now() };
    return this.place === 'own' && placeOf(this.run, this.note, here) === 'own';
  }

  /** From here on, what comes into an empty field is the user's. */
  private fillOver(fill: AbortController | null): void {
    if (fill === null || fill !== this.stopFill) return;
    this.stopFill = null;
    fill.abort();
    if (this.said === WAIT) this.said = '';
    this.watchTyping();
  }

  private watchTyping(): void {
    if (this.ends.signal.aborted) return;
    this.typed = new TypedAnswers(this.parts.site, this.run.company, this.known, this.typed);
  }

  private didSomething(event: Event): void {
    if (this.stopFill !== null || !this.isOwn() || !this.typed?.notice(event)) return;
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
    const click = clickedAt !== undefined && { clickedAt, wentAt: clickedAt, denied: false };
    this.keep({ typed: now, ready, ...click });
  }

  /** Writes the note at once: the page may be gone a moment later. */
  private keep(change: Partial<Note>): void {
    this.note = { ...this.note, ...change };
    if (this.parts.lost()) return this.letGo();
    void this.parts.store.set({ [noteKey(this.run.id)]: this.note });
    this.show();
  }

  private clicked(event: Event): void {
    if (!event.isTrusted || !this.isOwn()) return;
    const { site } = this.parts;
    const path = event.composedPath();
    const on = (button: HTMLElement | null) => button !== null && path.includes(button);
    const submits = on(site.submit());
    if (!submits && !on(site.next()) && !this.isFormButton(path)) {
      // A link elsewhere on the page leads away from the form, however soon after a button of it.
      if (this.note.wentAt !== null && path.some((e) => e instanceof HTMLAnchorElement))
        this.keep({ wentAt: null });
      return;
    }
    // While it is filled every submit of the page is stopped, the user's own too.
    if (this.stopFill !== null && (submits || on(site.next()))) {
      this.said = WAIT;
      return this.show();
    }
    clearTimeout(this.pause);
    if (submits) {
      this.collect(this.parts.now());
      this.watchSuccess();
    } else {
      this.keep({ wentAt: this.parts.now() });
      void this.watchNextPage();
    }
  }

  private isFormButton(path: EventTarget[]): boolean {
    const form = path.find((e) => e instanceof HTMLFormElement);
    return (
      form !== undefined &&
      path.some((e) => e instanceof Element && e.matches('button, [type=submit], [role=button]')) &&
      this.parts.site.fields().some((field) => form.contains(field.element))
    );
  }

  /** The browser found something missing in the form: the click just now sent nothing. */
  private refused(): void {
    const { clickedAt, wentAt } = this.note;
    const now = this.parts.now();
    if (Math.max(clickedAt ?? 0, wentAt ?? 0) > now - REFUSED_WITHIN_MS)
      this.keep({ clickedAt: null, wentAt: null });
  }

  private turning = false;
  /**
   * A form can turn its page without opening a new one: then none of its questions is still there.
   * Or it was the only page, and the site says thank you.
   */
  private async watchNextPage(): Promise<void> {
    const ids = () => this.parts.site.fields().map((field) => field.id);
    const before = new Set(ids());
    const turned = () => {
      const now = ids();
      const next = now.length > 0 && !now.some((id) => before.has(id));
      return next || this.parts.site.submitted() ? true : null;
    };
    if (before.size === 0 || this.turning) return;
    this.turning = true;
    const is = await until(turned, NEXT_WITHIN_MS, this.ends.signal);
    this.turning = false;
    if (is && this.stopFill === null && this.run.state === 'filled' && this.isOwn())
      void this.send({ type: 'continue', run: this.run.id });
  }

  /** Waits for the site's word on a submit, also after the user said that it did not go through. */
  private submitted(): boolean {
    return this.note.clickedAt !== null || this.note.denied;
  }

  private watching = false;
  /** Only after the user's submit click: the site's success page, here or where the click led. */
  private watchSuccess(): void {
    if (this.watching) return;
    this.watching = true;
    let waiting = false;
    const look = () => {
      waiting = false;
      if (!this.submitted() || !this.isOwn() || !this.parts.site.submitted()) return;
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
      this.keep({ clickedAt: null, denied: true });
      await this.send({ type: 'not_applied', run });
    } else if (!(await this.send({ type: 'applied', run, said: true }))) {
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

  /** Scrolls to a question, marks it for a moment, and puts the keyboard there: the user asked for it. */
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
    for (const box of [element, ...element.querySelectorAll<HTMLElement>(TAKES_KEYS)]) {
      box.focus({ preventScroll: true });
      if (document.activeElement === box) return;
    }
  }

  private show(): void {
    if (this.ends.signal.aborted || !this.stands) return;
    const { run, note } = this;
    // On another site only the question whether this is the form: what the user typed is not shown.
    if (this.place !== 'own') {
      if (run.state !== 'filling')
        this.bar.show({
          run,
          left: [],
          drafts: false,
          typed: [],
          offering: false,
          said: '',
          again: false,
        });
      return;
    }
    const offering = hasOffer(note);
    const untouched = run.state === 'filled' && !this.last && !run.applied;
    const again = untouched && !this.submitted() && this.parts.site.fields().length > 0;
    // A later page with nothing to say or ask stays as it is.
    if (untouched && !again && !offering && !run.asking) return this.bar.hide();
    const { said } = this;
    const left = this.stillEmpty();
    const drafts = this.asksForWriting(left);
    this.bar.show({ run, left, drafts, typed: note.typed, offering, said, again });
  }

  /** Jobfily cannot be reached from this page any more: says so once, and leaves the form alone. */
  private letGo(): void {
    if (this.ends.signal.aborted) return;
    this.ends.abort();
    this.stopFill?.abort();
    clearTimeout(this.pause);
    this.bar.say('The Jobfily extension was updated', UPDATED);
  }

  private stillEmpty(): PageResult['needsYou'] {
    if (!this.last || this.stopFill) return [];
    const fields = new Map(this.parts.site.fields().map((field) => [field.id, field]));
    return this.last.needsYou.filter((need) => {
      const field = fields.get(need.id);
      return field !== undefined && this.parts.site.read(field).length === 0;
    });
  }

  /** Whether a question left asks for writing, which the user's own Claude could draft. */
  private asksForWriting(left: PageResult['needsYou']): boolean {
    const ids = new Set(left.map((need) => need.id));
    return this.parts.site
      .fields()
      .some((field) => ids.has(field.id) && isWritten(field.question, field.kind));
  }

  private async send<M extends ToWorker>(message: M): Promise<Answers[M['type']] | null> {
    const answer = await this.parts.send(message);
    if (answer === null && this.parts.lost()) this.letGo();
    return answer;
  }
}

/** What the keyboard can be in; one that is hidden does not take it. */
const TAKES_KEYS = 'input, select, textarea, button, [contenteditable="true"], [tabindex]';

/** The modal dialog the form is in, if any. */
function openDialogOf(site: Site): Element | null {
  const dialog = site.fields()[0]?.element.closest('dialog') ?? null;
  return dialog?.matches(':modal') ? dialog : null;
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
