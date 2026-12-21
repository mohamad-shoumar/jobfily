import type { Run } from '../fill/stored';
import { words } from '../fill/words';
import { COLORS, DARK_COLORS } from './colors';
import { button, el, redraw } from './dom';
import { ASK_STYLES, askView } from './ask';
import { draftRequest } from './draft';
import { type Corner, freeCorner } from './place';

/** What the bar shows now. */
export interface View {
  run: Run;
  /** Questions of this page still empty. */
  left: { id: string; question: string; required: boolean }[];
  /** Some of them ask for writing, which the user's own Claude could draft. */
  drafts: boolean;
  /** The answer just saved, for a few seconds: the user may take it back. */
  saved: { question: string } | null;
  /** One line about the last thing done. */
  said: string;
  /** The page was loaded again since it was filled. */
  again: boolean;
}

export interface BarEvents {
  goTo(id: string): void;
  continueFilling(): void;
  /** Takes back the answer just saved. */
  undo(): void;
  wentThrough(yes: boolean): void;
}

const MARGIN = 12;
const MAX_LEFT = 8;
const SMALL = 480;

const STYLES = `
:host { all: initial; }
.bar {
  ${COLORS}
  position: fixed; z-index: 2147483647; box-sizing: border-box;
  width: min(clamp(240px, calc(50vw - 372px), 320px), calc(100vw - 24px));
  max-height: min(70vh, 520px); overflow: auto; padding: 12px 14px; border: 1px solid var(--border);
  border-radius: 12px; background: var(--back); color: var(--text); box-shadow: 0 6px 24px rgb(0 0 0 / .18);
  font: 14px/1.4 system-ui, sans-serif; text-align: left;
}
.bar.folded { width: auto; padding: 4px 6px; border-radius: 999px; }
@media (prefers-color-scheme: dark) {
  .bar { ${DARK_COLORS} }
}
.top-right { top: 12px; right: 12px; } .top-left { top: 12px; left: 12px; }
.bottom-right { bottom: 12px; right: 12px; } .bottom-left { bottom: 12px; left: 12px; }
header { display: flex; justify-content: space-between; align-items: center; gap: 8px; color: var(--soft); font-size: 12px; }
h2 { font-size: 14px; font-weight: 600; margin: 10px 0 4px; }
p { margin: 2px 0 0; } .status b { display: block; } .soft { color: var(--soft); }
button { font: inherit; cursor: pointer; padding: 5px 10px; border-radius: 8px; border: 1px solid var(--border); background: none; color: inherit; }
button.main { background: var(--accent); border-color: var(--accent); color: var(--on-accent); }
button:disabled { opacity: .5; cursor: default; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button.link { display: block; width: 100%; padding: 4px 0; border: 0; border-top: 1px solid var(--line); border-radius: 0; text-align: left; overflow-wrap: anywhere; }
button.link:hover { text-decoration: underline; }
button.close { border: 0; padding: 2px 6px; }
${ASK_STYLES}
.saved { margin: 8px 0 0; color: var(--soft); font-size: 13px; }
.saved button { padding: 0; border: 0; color: var(--link); text-decoration: underline; font-size: inherit; }`;

/**
 * Jobfily's small box on the form's page. It lives in a shadow root, so the page's styles and the
 * filler's search for fields do not reach it, and it moves to another corner when it would lie over
 * one of the form's buttons. In a window of 1280 it is narrower, to fit beside a form some 700 wide.
 */
export class Bar {
  private readonly host = el('div');
  private readonly box = el('section', { className: 'bar top-right' });
  private readonly status = el('div', { className: 'status' });
  private readonly rest = el('div');
  /** Open, unless the window is so small (a phone's, or zoomed in on) that it would hide the form. */
  private folded = innerWidth < SMALL;
  private shown = '';
  private readonly ends = new AbortController();

  constructor(
    private readonly on: BarEvents,
    /** The form's buttons, which must stay free. */
    private readonly keepFree: () => (HTMLElement | null)[],
    /** Where it is put: what lies outside an open modal dialog cannot be clicked. */
    private readonly home: () => Element = () => document.documentElement,
  ) {
    const root = this.host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLES);
    root.adoptedStyleSheets = [sheet];
    this.box.setAttribute('aria-label', 'Jobfily');
    // Read out when it changes, without taking the user away from the form.
    this.status.setAttribute('role', 'status');
    root.append(this.box);
    // The page must not take a key or click in the bar for one in its form.
    for (const type of ['keydown', 'keypress', 'keyup', 'click', 'mousedown', 'mouseup', 'submit'])
      this.host.addEventListener(type, (event) => event.stopPropagation());
    const { signal } = this.ends;
    const move = () => this.place();
    addEventListener('scroll', move, { passive: true, capture: true, signal });
    addEventListener('resize', move, { signal });
  }

  private asked = false;
  show(view: View): void {
    // A question does not stay behind the folded bar.
    if (view.run.asking && !this.asked) this.folded = false;
    this.asked = view.run.asking;
    this.putHome();
    // Drawn again only when something changed: a drawn-again button loses the keyboard's place.
    const now = JSON.stringify([view, this.folded]);
    if (now === this.shown) return this.place();
    this.shown = now;
    redraw(this.box, () => this.draw(view));
    this.place();
  }

  /** The last thing said here. */
  say(title: string, line: string): void {
    this.ends.abort();
    this.status.replaceChildren(el('b', { textContent: title }), el('p', {}, line));
    const close = button('✕', () => this.host.remove());
    close.className = 'close';
    close.setAttribute('aria-label', 'Hide Jobfily');
    this.box.classList.remove('folded');
    this.box.replaceChildren(
      el('header', {}, el('span', { textContent: 'Jobfily' }), close),
      this.status,
    );
    this.putHome();
  }

  private putHome(): void {
    const home = this.home();
    if (this.host.parentNode !== home) home.append(this.host);
  }

  hide(): void {
    this.host.remove();
    this.shown = '';
  }

  remove(): void {
    this.ends.abort();
    this.host.remove();
  }

  private draw(view: View): void {
    const { run } = view;
    this.box.classList.toggle('folded', this.folded);
    const left = run.applied || run.state === 'filling' ? [] : view.left;
    const count = left.length > 0 ? `: ${left.length} need${left.length === 1 ? 's' : ''} you` : '';
    const fold = button(this.folded ? `Jobfily${count}` : '✕', () => {
      this.folded = !this.folded;
      this.show(view);
    });
    fold.className = 'close';
    fold.dataset.key = 'fold';
    fold.setAttribute('aria-label', this.folded ? `Show Jobfily${count}` : 'Hide Jobfily');
    fold.setAttribute('aria-expanded', String(!this.folded));
    if (this.folded) return this.box.replaceChildren(fold);

    const { title, next } = run.applied
      ? { title: 'Applied', next: 'Jobfily has marked this job as applied.' }
      : view.again
        ? { title: 'This page was loaded again', next: 'Click Continue filling to fill it.' }
        : words(run);
    const line = view.said || next;
    if (this.status.textContent !== title + line)
      this.status.replaceChildren(el('b', { textContent: title }), el('p', {}, line));

    const canGoOn =
      !run.applied &&
      (run.state === 'needs_check' ||
        (run.state === 'filled' && (run.hasNext || view.again)) ||
        (run.state === 'failed' && run.failure !== 'job_closed' && run.failure !== 'no_access'));
    this.rest.replaceChildren(
      ...[
        left.length > 0 &&
          el(
            'nav',
            { ariaLabel: 'Left for you' },
            el('h2', { textContent: 'Left for you' }),
            ...left.slice(0, MAX_LEFT).map((need) => {
              const go = button(need.required ? `${need.question} *` : need.question, () =>
                this.on.goTo(need.id),
              );
              go.className = 'link';
              return go;
            }),
            left.length > MAX_LEFT &&
              el('p', { className: 'soft', textContent: `and ${left.length - MAX_LEFT} more` }),
          ),
        left.length > 0 && view.drafts && askClaude(run.company),
        canGoOn &&
          el(
            'p',
            { className: 'buttons' },
            button('Continue filling', this.on.continueFilling, 'main'),
          ),
        view.saved && this.savedNote(view.saved.question),
        run.asking &&
          askView({
            yes: () => this.on.wentThrough(true),
            no: () => this.on.wentThrough(false),
          }),
      ].filter((part) => part !== false && part !== null),
    );
    this.box.replaceChildren(
      el('header', {}, el('span', { textContent: 'Jobfily' }), fold),
      this.status,
      this.rest,
    );
  }

  /** "Saved · Undo": small, and gone in a few seconds. */
  private savedNote(question: string): HTMLElement {
    const undo = button('Undo', this.on.undo);
    undo.setAttribute('aria-label', `Undo saving your answer to “${question}”`);
    const note = el('p', { className: 'saved' }, 'Saved · ', undo);
    note.setAttribute('role', 'status');
    return note;
  }

  private corner: Corner = 'top-right';
  private place(): void {
    if (!this.host.isConnected) return;
    const avoid = this.keepFree().flatMap((item) => {
      const box = item?.getBoundingClientRect();
      return box && box.width > 0 ? [box] : [];
    });
    const corner = freeCorner(
      this.box.getBoundingClientRect(),
      { width: document.documentElement.clientWidth, height: innerHeight },
      MARGIN,
      avoid,
    );
    if (corner === this.corner) return;
    this.box.classList.replace(this.corner, corner);
    this.corner = corner;
  }
}

/** One line: the request that has the user's own Claude draft the written answers, to copy. */
function askClaude(company: string): HTMLElement {
  const request = draftRequest(company);
  const copy = button('Copy', () => {
    const copied = navigator.clipboard?.writeText(request) ?? Promise.reject(new Error('none'));
    void copied.then(
      () => (copy.textContent = 'Copied'),
      () => (copy.textContent = 'Copy it from the line above'),
    );
  });
  copy.dataset.key = 'copy-request';
  const part = el(
    'div',
    { className: 'ask-claude' },
    el('h2', { textContent: 'Ask Claude to draft these' }),
    el('p', { className: 'soft' }, el('q', { textContent: request })),
    el('p', {}, copy),
  );
  part.setAttribute('aria-label', 'Ask Claude');
  return part;
}
