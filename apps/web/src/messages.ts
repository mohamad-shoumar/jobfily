import { ApiFailure } from './http';

/**
 * What a page says when something fails: always the app's own sentences, never the api's text or an
 * error message, which may hold details meant for developers.
 */

const UNKNOWN_FILTER = 'These filters could not be used. Please check them and try again.';
const SOMETHING_WRONG = 'Something went wrong. Please try again.';
const UNAVAILABLE = 'Joblify is not answering right now. Please try again in a moment.';

/** Refusals the api names by a code. */
const CODES: Record<string, string> = {
  hidden: 'You marked this job "not for me". Show it again from your account page first.',
  changed: 'This was saved somewhere else since you opened it. Reload the page to see it.',
  too_many:
    'Your tracker is full: it holds 2,000 jobs. Remove some you are done with, then try again.',
  moved: 'This job has moved on your tracker since. Reload the page to see where it is.',
};

/** A refused answer of the profile in plain words, chosen by its path ("answers.contact.phone"). */
function answerMessage(path: string): string {
  const [, group, field] = path.split('.');
  if (field === 'phone')
    return 'Phone numbers use digits, spaces and + ( ) -, like +44 20 7946 0000.';
  if (field === 'linkedin' || field === 'github' || field === 'website')
    return 'Links must be web addresses, like github.com/your-name.';
  if (field === 'dateOfBirth') return 'Write the date like 1990-01-31.';
  if (field === 'timeZone') return 'Pick a time zone from the list.';
  if (group === 'pay') return 'Pay is a whole number, with a three-letter currency such as EUR.';
  if (group === 'citizenships' || group === 'workCountries' || field === 'country')
    return 'Pick each country from the list, once.';
  return 'Some answers could not be saved. Please check them and try again.';
}

/** A refused work history or saved answer in plain words; null for any other path. */
function profilePageMessage(problem: string, path: string): string | null {
  if (problem === 'question: about one company only')
    return 'This answer is about one company, so it cannot be saved for every job.';
  if (path === 'question' || path === 'answer')
    return 'This answer could not be saved. Please check it and try again.';
  if (problem === 'work: too much text')
    return 'Your jobs have more text than Joblify can keep. Please shorten the descriptions.';
  if (/^(work|education)(\.|$)/.test(path))
    return 'Some of your work history could not be saved. Please check it and try again.';
  return null;
}

/** A refused filter or answer in plain words, chosen by the field the problem names ("roles: ..."). */
export function problemMessage(problem: string): string {
  const path = problem.split(':', 1)[0]!.trim();
  if (path.startsWith('answers.') || path === 'answers') return answerMessage(path);
  if (path === 'field') return 'Pick a field from the list.';
  if (path === 'notifyWhenFieldOpens')
    return 'Emails are only for a field Joblify has no jobs in yet. Pick your field and try again.';
  const profilePage = profilePageMessage(problem, path);
  if (profilePage) return profilePage;
  const field = path.split('.', 1)[0]!;
  if (field === 'roles') return 'Pick at least one role.';
  if (field === 'countries') return 'Countries are two-letter codes, like DE or GB.';
  if (field === 'skills') {
    const unknown = /^skills: not in the skill registry: ([^<>]{1,600})$/.exec(problem)?.[1];
    return unknown
      ? `Joblify does not know these skills: ${unknown}. Check the spelling, or leave them out.`
      : 'Some of your skills could not be used. Check the spelling, or leave them out.';
  }
  return UNKNOWN_FILTER;
}

function waitMessage(seconds: number | null): string {
  if (seconds === null) return 'Too many tries. Please wait a few minutes and try again.';
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  return `Too many tries. Please wait ${minutes} minute${minutes === 1 ? '' : 's'} and try again.`;
}

/** Why the api refused a CV, by its error code. */
const CV_REFUSED: Record<string, string> = {
  pdf_only: 'That file is not a PDF. Save your CV as a PDF and add it again.',
  too_large: 'That file is over 5 MB. Please send a smaller PDF.',
};

/** One message for any failure. */
export function messageFor(error: unknown): string {
  if (!(error instanceof ApiFailure)) return SOMETHING_WRONG;
  if (error.code !== null && Object.hasOwn(CV_REFUSED, error.code)) return CV_REFUSED[error.code]!;
  switch (error.kind) {
    case 'unavailable':
      return UNAVAILABLE;
    case 'rate_limited':
      return waitMessage(error.retryAfterSeconds);
    case 'signed_out':
      return 'You are signed out. Please sign in again.';
    case 'not_found':
      return 'That is no longer here. It may have been removed.';
    case 'refused':
      return error.problems.length === 0
        ? UNKNOWN_FILTER
        : [...new Set(error.problems.map(problemMessage))].join(' ');
    default:
      return error.code !== null && Object.hasOwn(CODES, error.code)
        ? CODES[error.code]!
        : SOMETHING_WRONG;
  }
}

/** Whether trying the same request again may work: the api was down, or answered with an error. */
export function canRetry(error: unknown): boolean {
  return !(error instanceof ApiFailure) || error.kind === 'unavailable' || error.kind === 'failed';
}
