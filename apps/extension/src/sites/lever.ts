import type {
  Answer,
  Field,
  FillResult,
  FormAddress,
  Meaning,
  ResumeFile,
  Site,
} from '../form/types';
import { type City, cityFrom, cityQueries, pickCity } from './city';
import {
  attach,
  clean,
  emitChange,
  emitInput,
  fits,
  isForUserOnly,
  isYesNo,
  setValue,
  textWithout,
  until,
  writeDate,
} from './dom';

/**
 * Lever's form (jobs.lever.co/<company>/<job>/apply). One page, made on the server, with plain
 * controls and jQuery. Two things to know:
 * - Its CV reader writes what it finds into the form, over any field that is empty or did not get a
 *   `change`. So every field gets one, and the CV goes in after them.
 * - The reader always replaces the hidden half of the location, so the location goes last.
 */

const HOST = /^jobs(?:\.eu)?\.lever\.co$/;

/** The posting's link names the region (a job of the other one is "not found"). */
export const leverAddress: FormAddress = ({ url, boardSlug, externalId }) => {
  const posting = URL.canParse(url) ? new URL(url) : null;
  if (!posting || !HOST.test(posting.host))
    return `https://jobs.lever.co/${encodeURIComponent(boardSlug)}/${encodeURIComponent(externalId)}/apply`;
  return `https://${posting.host}${posting.pathname.replace(/\/+$/, '').replace(/\/apply$/, '')}/apply`;
};

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

const MEANINGS: Record<string, Meaning> = {
  resume: 'resume',
  name: 'full_name',
  email: 'email',
  phone: 'phone',
  location: 'location',
  org: 'current_company',
  pronouns: 'pronouns',
  country: 'country',
  'eeo[gender]': 'gender',
  'eeo[race]': 'ethnicity',
  'eeo[veteran]': 'veteran',
  'eeo[disability]': 'disability',
};

/** The country a survey asks for has neither a name nor an id. */
const COUNTRY = 'select.candidate-location';
/** A select whose answer shows or hides other questions. */
const LOCATION_OF_JOB = 'opportunityLocationId';

const UPLOAD_MS = 30_000;
const SEARCH_MS = 10_000;
/** After a connection that hung: the site's answers have taken up to 20 seconds to come back. */
const SLOW_SEARCH_MS = 22_000;

const form = () => document.querySelector<HTMLFormElement>('form#application-form');
const isSelect = (control: Control): control is HTMLSelectElement => control.tagName === 'SELECT';
const isTicked = (control: Control): control is HTMLInputElement =>
  control.type === 'checkbox' || control.type === 'radio';

const isShown = (element: Element | null | undefined) => {
  for (let at = element; at; at = at.parentElement)
    if (at.classList.contains('hidden') || getComputedStyle(at).display === 'none') return false;
  return !!element;
};

/** The name a control's answer is sent under. */
function nameOf(control: Control): string {
  if (control.matches(COUNTRY)) return 'country';
  if (control.id === 'customPronounsOption') return 'pronouns';
  return control.name || `#${control.id}`;
}

interface Question {
  id: string;
  name: string;
  box: HTMLElement;
  controls: [Control, ...Control[]];
}

/** The questions the applicant sees, each with its own controls, in page order. */
function questions(): Question[] {
  const found = new Map<string, Question>();
  const seen = form()?.querySelectorAll<HTMLElement>(
    '.application-question, .application-additional',
  );
  for (const box of seen ?? []) {
    if (!isShown(box) || box.parentElement?.closest('.application-question')) continue;
    if (box.querySelector('.awli-button') || box.matches('.awli-application-row')) continue;
    const own = new Map<string, Question>();
    for (const control of box.querySelectorAll<Control>('input, select, textarea')) {
      if (['hidden', 'submit', 'button'].includes(control.type)) continue;
      if (control.id === 'customPronounsTextField') continue;
      const name = nameOf(control);
      const same = own.get(name);
      if (same) {
        same.controls.push(control);
        continue;
      }
      // A company may have named two links the same.
      let id = name;
      for (let n = 2; found.has(id); n += 1) id = `${name}#${n}`;
      const question: Question = { id, name, box, controls: [control] };
      own.set(name, question);
      found.set(id, question);
    }
  }
  return [...found.values()];
}

const controlsOf = (id: string) => questions().find((question) => question.id === id)?.controls;

const NOT_WORDS = '.required, a, svg, input, small';
const boxText = (box: HTMLInputElement) => {
  const label = box.closest('label');
  return (
    textWithout(label?.querySelector('.application-answer-alternative'), NOT_WORDS) ||
    textWithout(label, NOT_WORDS)
  );
};

/** What can be chosen. An option may have words and no value: choosing it is choosing nothing. */
const realOptions = (select: HTMLSelectElement) =>
  [...select.options].filter((option) => option.value !== '' && !option.disabled);
const optionsOf = (controls: Control[]): string[] => {
  const [first] = controls;
  if (first && isSelect(first)) return realOptions(first).map((option) => clean(option.text));
  return controls
    .filter(isTicked)
    .filter((box) => box.id !== 'customPronounsOption')
    .map(boxText);
};

const sectionTitle = (box: Element) =>
  textWithout(box.closest('.section')?.querySelector('h4'), '.eeo-light-text') || null;

function questionText({ name, box, controls }: Question): string {
  if (name.startsWith('consent[')) return boxText(controls[0] as HTMLInputElement);
  const label = box.querySelector('.application-label');
  return (
    textWithout(label?.querySelector('.text') ?? label, '.required, a, svg') ||
    sectionTitle(box) ||
    ''
  );
}

/** The links are named by the company: "urls[LinkedIn (optional)]", "urls[Github]", "urls[Portfolio]". */
function meaningOf(name: string, question: string): Meaning | null {
  if (!name.startsWith('urls[')) return MEANINGS[name] ?? null;
  const said = `${name} ${question}`.toLowerCase();
  if (said.includes('linkedin')) return 'linkedin';
  if (/git ?hub/.test(said)) return 'github';
  return /portfolio|personal|urls\[website/.test(said) ? 'website' : null;
}

function kindOf(name: string, controls: [Control, ...Control[]], options: string[]): Field['kind'] {
  const [first] = controls;
  if (isSelect(first) || first.type === 'radio') return isYesNo(options) ? 'yes_no' : 'choice';
  if (first.type === 'checkbox') return name.startsWith('consent[') ? 'yes_no' : 'multi_choice';
  if (first.type === 'file') return 'file';
  if (first.type === 'number') return 'number';
  return first.tagName === 'TEXTAREA' ? 'long_text' : 'text';
}

function toField(asked: Question): Field {
  const { id, name, box, controls } = asked;
  const question = questionText(asked);
  const isConsent = name.startsWith('consent[');
  const options = isConsent ? [] : optionsOf(controls);
  const kind = kindOf(name, controls, options);
  return {
    id,
    question,
    kind,
    required:
      !!box.querySelector('.application-label .required, .required-field') ||
      controls.some((control) => control.required),
    options,
    meaning: meaningOf(name, question),
    row: null,
    section: sectionTitle(box),
    userOnly:
      isConsent ||
      name.startsWith('eeo[disabilitySignature') ||
      isForUserOnly(question, options.length > 0, options),
    element: box,
  };
}

/** Sets a value and says so: `change` also keeps the CV reader away from the field. */
function put(control: Control, value: string): void {
  setValue(control, value);
  emitInput(control);
  emitChange(control);
}

function write(control: HTMLInputElement | HTMLTextAreaElement, text: string): FillResult {
  if (!fits(control, text)) return done(false);
  put(control, text);
  return done(control.value === text);
}

function choose(controls: Control[], wanted: string[]): FillResult {
  const [first] = controls;
  const asked = wanted.map(clean);
  const options = optionsOf(controls);
  if (!first || asked.length === 0) return done(false);
  if (!asked.every((text) => options.includes(text))) return { ok: false, why: 'no_option' };
  if (isSelect(first)) {
    // Some values are not the words shown, and some end in a space: the option's own is used.
    const option = realOptions(first).find((o) => clean(o.text) === asked[0]);
    if (!option) return { ok: false, why: 'no_option' };
    put(first, option.value);
    return done(first.selectedOptions[0] === option);
  }
  const all = controls.filter(isTicked);
  if (first.type === 'radio' && asked.length > 1) return done(false);
  return tick(all, (box) => asked.includes(boxText(box)));
}

function tick(all: HTMLInputElement[], wanted: (box: HTMLInputElement) => boolean): FillResult {
  for (const box of all) {
    // Ticking one radio clears the others by itself.
    if (box.checked === wanted(box) || (box.type === 'radio' && !wanted(box))) continue;
    box.checked = wanted(box);
    emitInput(box);
    emitChange(box);
  }
  return done(all.every((box) => box.checked === wanted(box)));
}

const isReading = () => isShown(document.querySelector('.resume-upload-working'));

async function attachTo(control: HTMLInputElement, resume: ResumeFile) {
  attach(control, resume);
  if (control.name === 'resume') {
    await until(() => !isReading(), UPLOAD_MS);
    if (isShown(document.querySelector('.resume-upload-oversize'))) return done(false);
  }
  // The file goes with the form, so a CV the site could not read is still attached.
  return done(control.files?.[0]?.name === resume.fileName);
}

interface PickedCity {
  name?: string;
  /** Only in what the CV reader found. */
  address?: { city?: string; country?: { code?: string } };
}
const picked = (): PickedCity => {
  const held = document.querySelector<HTMLInputElement>('#selected-location')?.value;
  try {
    return (JSON.parse(held || '{}') as PickedCity | null) ?? {};
  } catch {
    return {};
  }
};
const pickedCity = () => clean(picked().name);

/** Whether the CV reader is done and has found the user's own city. */
function readerFound(city: City): boolean {
  const { address } = picked();
  if (isReading() || !address?.city || !address.country?.code) return false;
  return pickCity([`${address.city}, ${address.country.code}`], city) !== null;
}

/** Searches once; gives the option of the list that is the city, if it has it. */
async function search(
  control: HTMLInputElement | HTMLTextAreaElement,
  list: HTMLElement,
  query: string,
  city: City,
  wait: number,
): Promise<HTMLElement | 'not_there' | 'no_answer'> {
  const options = () => [...list.querySelectorAll<HTMLElement>('.dropdown-location')];
  const nothingFound = list.querySelector<HTMLElement>('.dropdown-no-results');
  // What an earlier search left would read as the answer to this one.
  for (const option of options()) option.remove();
  if (nothingFound) nothingFound.style.display = 'none';
  setValue(control, query);
  emitInput(control);
  // Only a key starts the search, and any will do. Never Enter, which can submit.
  control.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  const answered = () => options().length > 0 || isShown(nothingFound);
  await until(() => answered() || readerFound(city), wait);
  if (!answered()) return 'no_answer';
  const name = pickCity(
    options().map((option) => clean(option.textContent)),
    city,
  );
  return options().find((option) => clean(option.textContent) === name) ?? 'not_there';
}

async function findCity(
  control: HTMLInputElement | HTMLTextAreaElement,
  answer: Extract<Answer, { kind: 'text' }>,
): Promise<FillResult> {
  const city = answer.place ?? cityFrom(answer.text);
  const list = control.parentElement?.querySelector<HTMLElement>('.dropdown-container');
  if (!city || !list) return { ok: false, why: 'no_option' };
  const look = async (wait: number) => {
    for (const query of [answer.text, ...cityQueries(city)]) {
      const found = await search(control, list, query, city, wait);
      if (found !== 'not_there') return found;
    }
    return 'not_there';
  };
  const wasReading = isReading();
  let found = await look(SEARCH_MS);
  // The CV reader would replace the city after it is picked.
  await until(() => !isReading(), UPLOAD_MS);
  // Both go over one connection: when the reading hangs, so does the search.
  if (found === 'no_answer' && wasReading && !readerFound(city)) found = await look(SLOW_SEARCH_MS);
  const option = typeof found === 'object' ? found : null;
  if (!option && readerFound(city)) {
    setValue(control, pickedCity());
    list.style.display = 'none';
    return done(true);
  }
  if (!option) {
    // An open list empties the field at the next click elsewhere, so nothing is left half done.
    put(control, '');
    setCity('');
    list.style.display = 'none';
    return { ok: false, why: 'no_option' };
  }
  const name = clean(option.textContent);
  option.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  emitChange(control);
  return done(clean(control.value) === name && pickedCity() === name);
}

function setCity(value: string): void {
  const held = document.querySelector<HTMLInputElement>('#selected-location');
  if (held) setValue(held, value);
}

const done = (ok: boolean): FillResult => (ok ? { ok } : { ok, why: 'refused' });
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Whether the page's scripts listen to the CV field: a `change` without a file only makes them hide
 * the upload's messages.
 */
function listens(): boolean {
  const resume = document.querySelector<HTMLInputElement>('#resume-upload-input');
  const message = document.querySelector<HTMLElement>('.resume-upload-working');
  if (!resume || !message || resume.files?.length) return true;
  if (message.style.display !== 'none') emitChange(resume);
  return message.style.display === 'none';
}

const submitted = () => !!document.querySelector('[data-qa="msg-submit-success"]');

export const lever: Site = {
  name: 'lever',

  async ready(signal) {
    await until(() => document.readyState !== 'loading', Infinity, signal);
    if (submitted()) return 'submitted';
    if (!form()) return document.body.classList.contains('404') ? 'job_closed' : 'no_form';
    while (!listens()) {
      if (signal.aborted) return 'no_form';
      await pause(20);
    }
    // The listeners that keep the CV reader away from filled fields come one timer later.
    await pause(0);
    return 'form';
  },

  openRows: () => Promise.resolve(),
  fields: () =>
    questions()
      .map(toField)
      .filter((field) => field.question !== ''),
  options: (field) => Promise.resolve(field.options),

  async fill({ id, meaning, question }, answer, resume) {
    const controls = controlsOf(id);
    const first = controls?.[0];
    if (!controls || !first) return done(false);
    if (first.type === 'file' && 'files' in first)
      return answer.kind === 'resume' && resume ? attachTo(first, resume) : done(false);
    if (answer.kind === 'options') return choose(controls, answer.options);
    if (answer.kind === 'checked' && first.type === 'checkbox' && controls.length === 1)
      return tick([first as HTMLInputElement], () => answer.checked);
    if (isSelect(first) || isTicked(first)) return done(false);
    if (answer.kind === 'date')
      return write(first, writeDate(answer.date, `${question} ${first.placeholder}`));
    if (answer.kind !== 'text') return done(false);
    if (meaning === 'location') return findCity(first, answer);
    return write(first, answer.text);
  },

  read({ id, meaning }) {
    const controls = controlsOf(id);
    const first = controls?.[0];
    if (!controls || !first) return [];
    if (first.type === 'file')
      return 'files' in first ? [...(first.files ?? [])].map((file) => file.name) : [];
    if (isSelect(first))
      return first.value === ''
        ? []
        : [...first.selectedOptions].map((option) => clean(option.text));
    if (isTicked(first))
      return controls
        .filter(isTicked)
        .filter((box) => box.checked)
        .map(boxText);
    // Shown one city while another would be sent: not an answer.
    const other = meaning === 'location' ? pickedCity() : '';
    return first.value === '' || (other !== '' && other !== clean(first.value))
      ? []
      : [first.value];
  },

  // It waits for the CV, and needs as long.
  overlaps: ({ meaning }) => meaning === 'location',

  order({ meaning, id }) {
    if (id === LOCATION_OF_JOB || meaning === 'country') return -1;
    // The CV reader fills in a city too. The user's own is searched meanwhile and picked after it.
    return meaning === 'resume' || meaning === 'location' ? 1 : 0;
  },

  next: () => null,
  submit: () => document.querySelector<HTMLElement>('#btn-submit'),
  submitted,
};
