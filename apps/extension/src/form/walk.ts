import type { AutofillPlan } from '@jobfily/shared';
import { fillPage, type FillOptions } from './fill-page';
import { couldSubmit, press } from './safety';
import type { PageKind, PageResult, ResumeFile, Site } from './types';
import { until } from './wait';

/**
 * The walk through a form's pages. Whether to go on is decided from what the page turned out to be;
 * Next is pressed only when every required question holds an answer and nothing could submit.
 */
export type Step =
  /** Press `button`: the form has another page. */
  | { go: 'next'; button: HTMLElement }
  /** This page needs the user: a required question is empty, or the site did not let us past it. */
  | { go: 'user' }
  /** The last or only page: ready to review and submit. */
  | { go: 'review' }
  /** Not a form to fill. */
  | { go: 'stop'; page: Exclude<PageKind, 'form'> };

/** More pages than any real form has: something goes round in circles. */
const MAX_PAGES = 12;

/** What tells one page of a form from another, in any document: keep these as the walk goes. */
export function pageKey(result: PageResult): string {
  return result.questions.map((q) => `${q.kind}:${q.question}`).join('\n');
}

/**
 * What to do after a page was filled. `next` is the site's next(), and `walked` the keys of the
 * pages whose Next was pressed before this one.
 */
export function nextStep(
  result: PageResult,
  next: HTMLElement | null,
  walked: readonly string[],
): Step {
  if (result.page === 'no_form' && walked.length > 0) return { go: 'review' };
  if (result.page !== 'form') return { go: 'stop', page: result.page };
  if (result.needsYou.some((question) => question.required)) return { go: 'user' };
  if (next === null || couldSubmit(next)) return { go: 'review' };
  if (next.matches(':disabled, [aria-disabled="true"]')) return { go: 'user' };
  // The same page again: the site refused something on it.
  if (walked.includes(pageKey(result)) || walked.length >= MAX_PAGES) return { go: 'user' };
  return { go: 'next', button: next };
}

/**
 * Presses Next and waits for the form to change in this document; false when it did not. When Next
 * opens a new document this script ends with the old one. fillPage must be done: it holds submits,
 * and Next may be one.
 */
export async function turnPage(
  site: Site,
  button: HTMLElement,
  signal: AbortSignal,
): Promise<boolean> {
  const ids = () =>
    site
      .fields()
      .map((field) => field.id)
      .join('\n');
  const wrong = () => document.querySelectorAll('[aria-invalid="true"]').length;
  const [before, wrongBefore] = [ids(), wrong()];
  press(button);
  const turned = () => (ids() !== before ? true : wrong() > wrongBefore ? false : null);
  return (await until(turned, 15_000, signal)) ?? false;
}

export interface WalkOptions {
  signal: AbortSignal;
  /** After each field. */
  progress(): void;
  /** After each page. `goingOn`: Next is about to be pressed, which may end this document. */
  page(result: PageResult, goingOn: boolean): Promise<void>;
  /** The keys (pageKey) of the pages walked in earlier documents of this fill. */
  walked?: readonly string[];
}

/**
 * Fills the form from this page on: page after page, until one needs the user or is the last. When
 * Next opens a new document, the walk goes on by being called again there.
 */
export async function walkForm(
  site: Site,
  plan: AutofillPlan,
  resume: ResumeFile | null,
  on: WalkOptions,
  fill: Pick<FillOptions, 'now' | 'answers'> = { now: Date.now },
): Promise<void> {
  const { signal } = on;
  const walked = [...(on.walked ?? [])];
  while (!signal.aborted) {
    const result = await fillPage(site, plan, resume, {
      ...fill,
      signal,
      onProgress: () => on.progress(),
    });
    const step = nextStep(result, site.next(), walked);
    await on.page(result, step.go === 'next');
    if (step.go !== 'next' || signal.aborted) return;
    walked.push(pageKey(result));
    // When the page did not turn, filling it again finds what the site wants, or the user's part.
    await turnPage(site, step.button, signal);
  }
}
