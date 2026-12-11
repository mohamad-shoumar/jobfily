import { postingOf } from '../sites/index';
import type { Note, Run } from './stored';

/**
 * Whose page it is that opened in a run's tab. The user can lead that tab anywhere, so the plan and
 * the CV go to the run's own form only, and only what happens there says anything about its job.
 */
export type Place =
  /** The run's form, or the page its form led to. */
  | 'own'
  /** The job site without a posting, where a closed one leads: what it says counts, it gets nothing. */
  | 'notice'
  /** Another site, while the run waits for the user: the form only when they say so. */
  | 'ask';

/** A button of the form leads to the next page within this; an upload may come first. */
const LEADS_WITHIN_MS = 60_000;

const originOf = (url: string) => (URL.canParse(url) ? new URL(url).origin : null);
const pageOf = (url: URL) => url.origin + url.pathname + url.search;

/** Whether the user clicked a button of the form just now. */
export const wentOn = ({ wentAt }: Pick<Note, 'wentAt'>, now: number) =>
  wentAt !== null && now - wentAt < LEADS_WITHIN_MS;

/** Whether the run has stopped at something the user may settle on another page. */
const waits = (run: Run) =>
  !run.applied &&
  (run.state === 'needs_check' ||
    (run.state === 'filled' && run.hasNext) ||
    (run.state === 'failed' && (run.failure === 'sign_in_needed' || run.failure === 'no_form')));

/** Null: nothing to the run. `from`: the page that led here, as the browser says it. */
export function placeOf(
  run: Run,
  note: Pick<Note, 'wentAt'>,
  { url, from, now }: { url: string; from: string; now: number },
): Place | null {
  if (!URL.canParse(url)) return null;
  const at = new URL(url);
  // The address Jobfily opened leads on by itself: the first page, or one that page's script opened.
  const first =
    run.state === 'filling' &&
    !run.begun &&
    (run.form === null || originOf(run.form) === originOf(from));

  const known = postingOf(at);
  if (known) {
    if (known.ats !== run.posting?.ats) return null;
    if (known.id !== null) return known.id === run.posting.externalId ? 'own' : null;
    return first ? 'notice' : null;
  }
  if (first) return 'own';
  if (run.form !== null && originOf(run.form) === at.origin) {
    if (wentOn(note, now) || pageOf(new URL(run.form)) === pageOf(at)) return 'own';
  }
  return waits(run) ? 'ask' : null;
}
