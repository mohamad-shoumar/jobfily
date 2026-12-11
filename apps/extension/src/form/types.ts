import type { AutofillPlan, FormQuestion } from '@jobfily/shared';

/**
 * The parts of a fill, and who does what:
 *   sites/    one adapter per job site, and a general one: finds the form's questions, and sets a value
 *             in a way that site accepts. Knows nothing about the user.
 *   answers/  decides the answer to a question from the user's plan. Knows nothing about pages.
 *   form/     goes through a page: asks for the answers, fills, and reads back.
 */

/**
 * What the site's own markup says a field is (its id or name), when it does. Surer than the label,
 * which is the company's wording, and in any language.
 */
export type Meaning =
  | 'first_name'
  | 'last_name'
  | 'full_name'
  | 'preferred_name'
  | 'email'
  | 'phone'
  | 'phone_country'
  | 'location'
  | 'country'
  | 'city'
  | 'region'
  | 'postal_code'
  | 'street'
  | 'linkedin'
  | 'github'
  | 'website'
  | 'resume'
  | 'cover_letter'
  | 'current_company'
  | 'pronouns'
  | 'gender'
  | 'ethnicity'
  | 'hispanic_or_latino'
  | 'veteran'
  | 'disability'
  // One row of a repeatable list (Field.row says which).
  | 'job_company'
  | 'job_title'
  | 'job_location'
  | 'job_description'
  | 'school'
  | 'degree'
  | 'field_of_study'
  | 'start_date'
  | 'start_month'
  | 'start_year'
  | 'end_date'
  | 'end_month'
  | 'end_year'
  | 'is_current';

/**
 * What goes into a field.
 * - text: typed as it is. For a place search it is "City, Country", and `place` helps to pick.
 * - options: the options to choose, word for word from the question's own list (one, for a choice).
 * - checked: a single box.
 * - date: YYYY-MM-DD; the adapter writes it the way the field wants.
 * - resume: the user's CV.
 */
export type Answer =
  | { kind: 'text'; text: string; place?: { city: string; region: string | null; country: string } }
  | { kind: 'options'; options: string[] }
  | { kind: 'checked'; checked: boolean }
  | { kind: 'date'; date: string }
  | { kind: 'resume' };

/** Where an answer came from. `job` is an answer kept for this job only. */
export type AnswerSource = 'profile' | 'work_history' | 'saved' | 'job' | 'resume';

/** One question on the page now. */
export interface Field {
  /** The same each time the page is read, and unique on it. */
  id: string;
  question: string;
  kind: FormQuestion['kind'];
  required: boolean;
  /** Empty when the site shows them only once opened: options() then gives them. */
  options: string[];
  meaning: Meaning | null;
  row: { list: 'work' | 'education'; index: number } | null;
  /** The section's title ("Voluntary self-identification"), when there is one. */
  section: string | null;
  /** Never filled, and left for the user: a consent, a riddle for people, a signature. */
  userOnly: boolean;
  /** What to highlight when it is left for the user. */
  element: HTMLElement;
}

export type FillResult =
  /** The field shows the answer, and the site took it. */
  | { ok: true }
  /** no_option: the site's list has nothing that fits. refused: the site did not keep the value. */
  | { ok: false; why: 'no_option' | 'refused' };

export interface ResumeFile {
  fileName: string;
  bytes: Uint8Array;
}

/** What a page turned out to be. */
export type PageKind = 'form' | 'job_closed' | 'sign_in' | 'bot_check' | 'no_form' | 'submitted';

/** One job site's forms. Works on `document`, with script events only, and never focuses a field or sends Enter. */
export interface Site {
  name: string;
  /**
   * The fields that may be filled while others still are: the site takes them side by side, which is
   * much faster. The adapter keeps apart what cannot overlap. True: all of them. A file always may;
   * the others go one at a time.
   */
  overlaps?: boolean | ((field: Field) => boolean);
  /**
   * Waits until the page shows what it is and takes values; `signal` ends the wait (then `no_form`).
   * An adapter that cannot say more than "this is not my form" answers no_form.
   */
  ready(signal: AbortSignal): Promise<PageKind>;
  /**
   * Adds rows to the form's repeatable lists, as many as the user has and the form takes. Does
   * nothing on a site without such lists.
   */
  openRows(counts: { work: number; education: number }): Promise<void>;
  /** The form's visible questions, in page order. Read again after filling: answers reveal questions. */
  fields(): Field[];
  /** The options of a choice whose list is shown only once opened; leaves it closed. */
  options(field: Field): Promise<string[]>;
  /** Sets the answer and waits until the site has taken it. */
  fill(field: Field, answer: Answer, resume: ResumeFile | null): Promise<FillResult>;
  /** What the field holds now, as the page shows it: [] when empty. A file field gives the file's name. */
  read(field: Field): string[];
  /**
   * Fields to fill first, and last, when the order matters on this site (a CV parser that overwrites,
   * a choice that shows or hides a section). Lower goes first; 0 is normal. While a file uploads,
   * the other fields of its order are filled; those of a higher order wait until it is done.
   */
  order(field: Field): number;
  /**
   * The button that seems to lead to the form's next page, for the user to press: we never do, as no
   * page says for sure that it does not send. Null where the form can be sent.
   */
  next(): HTMLElement | null;
  /** The button that submits, only to notice the user's own click on it. */
  submit(): HTMLElement | null;
  /** Whether the page shows that an application was sent, after the user submitted. */
  submitted(): boolean;
}

/** The form's address for a job, when the site has one that needs no click; else the posting's link. */
export type FormAddress = (job: AutofillPlan['job']) => string;

/** How one page went. */
export interface PageResult {
  page: PageKind;
  /** Questions that hold an answer now, whoever gave it. */
  filled: number;
  total: number;
  /** Questions left for the user: required ones first. */
  needsYou: { id: string; question: string; required: boolean }[];
  questions: FormQuestion[];
  hasNext: boolean;
  /** Milliseconds of each step, for measuring: ready, resume, each field, ... */
  steps: { step: string; ms: number }[];
}
