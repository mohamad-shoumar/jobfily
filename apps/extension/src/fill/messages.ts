import { type AutofillPlan, SaveAnswers } from '@jobfily/shared';
import { z } from 'zod';
import type { PageResult } from '../form/types';
import type { Run } from './stored';

/**
 * Messages to the service worker, from the form's page and from the options page. Each names its run;
 * the worker checks that the sender is that run's tab, or a page of the extension.
 */
const about = { run: z.string() };
export const ToWorker = z.discriminatedUnion('type', [
  /** A page opened in a run's tab: whose is it? Answer: Run, or null. */
  z.object({ type: z.literal('hello') }),
  /** What to fill with. Answer: Material, or null when Jobfily did not give it. */
  z.object({ type: z.literal('material'), ...about }),
  /** Still at work. */
  z.object({ type: z.literal('progress'), ...about }),
  /** One page is done. */
  z.object({
    type: z.literal('page'),
    ...about,
    goingOn: z.boolean(),
    result: z.custom<PageResult>((value) => typeof value === 'object' && value !== null),
  }),
  /** The filler broke. */
  z.object({ type: z.literal('broken'), ...about }),
  z.object({ type: z.literal('continue'), ...about }),
  /** The site's success page followed the user's click, or the user says it went through. Answer: whether Jobfily knows. */
  z.object({ type: z.literal('applied'), ...about }),
  z.object({ type: z.literal('not_applied'), ...about }),
  /** Answer: how many Jobfily kept and refused; null when it could not be asked. */
  z.object({ type: z.literal('save'), ...about, answers: SaveAnswers }),
  /** The offer is dealt with. */
  z.object({ type: z.literal('settled'), ...about }),
]);
export type ToWorker = z.infer<typeof ToWorker>;

/** A message cannot carry bytes, so the CV goes as base64. */
export interface Material {
  plan: AutofillPlan;
  resume: { fileName: string; base64: string } | null;
}

export interface Kept {
  saved: number;
  refused: number;
}

export interface Answers {
  hello: Run | null;
  material: Material | null;
  progress: null;
  page: null;
  broken: null;
  continue: null;
  applied: boolean;
  not_applied: null;
  save: Kept;
  settled: null;
}
