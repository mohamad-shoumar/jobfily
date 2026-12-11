import type { AutofillPlan } from '@jobfily/shared';
import { fillPage, type FillOptions } from './fill-page';
import type { PageResult, ResumeFile, Site } from './types';

/** What tells one page of a form from another, in any document. */
export function pageKey(result: PageResult): string {
  return result.questions.map((q) => `${q.kind}:${q.question}`).join('\n');
}

export interface WalkOptions {
  signal: AbortSignal;
  /** After each field. */
  progress(): void;
  /** After the page. `goingOn` is never true: the user presses Next, and that page is filled anew. */
  page(result: PageResult, goingOn: boolean): Promise<void>;
  walked?: readonly string[];
}

/** Fills the page that is open and tells how it went. */
export async function walkForm(
  site: Site,
  plan: AutofillPlan,
  resume: ResumeFile | null,
  { signal, progress, page }: WalkOptions,
  fill: Pick<FillOptions, 'now' | 'answers'> = { now: Date.now },
): Promise<void> {
  if (signal.aborted) return;
  await page(await fillPage(site, plan, resume, { ...fill, signal, onProgress: progress }), false);
}
