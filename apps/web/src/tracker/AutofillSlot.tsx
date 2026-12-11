import type { AutofillRun } from '@jobfily/shared';

/**
 * The one place for a job's Autofill button and how its last run went, on the tracker card, the
 * signed-in shortlist's rows and the job drawer. Shows nothing until Autofill is there.
 */
export function AutofillSlot(_props: {
  job: { id: string; title: string };
  /** The last run, where the page knows it (the tracker); undefined on the shortlist. */
  run?: AutofillRun | null;
}) {
  return null;
}
