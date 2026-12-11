import type {
  Answer,
  Field,
  FillResult,
  FormAddress,
  Meaning,
  ResumeFile,
  Site,
} from '../form/types';
import { press } from '../form/safety';
import { cityFrom, cityQueries, pickCity } from './city';
import {
  attach,
  clean,
  emitInput,
  fits,
  isForUserOnly,
  nextTask,
  plain,
  setValue,
  textWithout,
  until,
  writeDate,
} from './dom';

/**
 * Greenhouse's form (job-boards.greenhouse.io/embed/job_app). One page, made with React and
 * react-select. The server sends the form first and React then replaces its elements, so nothing may
 * be filled before ready(). No field is ever focused: focusing makes the site copy a signed-in
 * visitor's saved answers into the empty ones.
 */

/** Data of companies in the EU and in Australia is kept apart, and the posting's number says where. */
function region(externalId: string): string {
  if (!/^\d{10,}$/.test(externalId)) return '';
  if (externalId.endsWith('101')) return '.eu';
  return externalId.endsWith('201') ? '.anz' : '';
}

/** Works for a job listed only on the company's own site too, where the posting's link does not. */
export const greenhouseAddress: FormAddress = ({ boardSlug, externalId }) =>
  `https://job-boards${region(externalId)}.greenhouse.io/embed/job_app?for=${encodeURIComponent(boardSlug)}&token=${encodeURIComponent(externalId)}`;

const MEANINGS: Record<string, Meaning> = {
  first_name: 'first_name',
  last_name: 'last_name',
  preferred_name: 'preferred_name',
  email: 'email',
  phone: 'phone',
  country: 'phone_country',
  'candidate-location': 'location',
  resume: 'resume',
  cover_letter: 'cover_letter',
  gender: 'gender',
  hispanic_ethnicity: 'hispanic_or_latino',
  race: 'ethnicity',
  veteran_status: 'veteran',
  disability_status: 'disability',
};

/** A row's fields are named like "title-0" and "degree--0". */
const WORK: Record<string, Meaning> = {
  'company-name': 'job_company',
  title: 'job_title',
  'start-date-month': 'start_month',
  'start-date-year': 'start_year',
  'end-date-month': 'end_month',
  'end-date-year': 'end_year',
  'current-role': 'is_current',
};
const EDUCATION: Record<string, Meaning> = {
  school: 'school',
  degree: 'degree',
  discipline: 'field_of_study',
  'start-month': 'start_month',
  'start-year': 'start_year',
  'end-month': 'end_month',
  'end-year': 'end_year',
};
const LISTS = {
  work: { box: '.employment--container', row: '.employment-form', meanings: WORK },
  education: { box: '.education--container', row: '.education--form', meanings: EDUCATION },
} as const;

/** Lists the site searches on its server as one types; they are too long to show whole. */
const SEARCHED = new Set<Meaning | null>(['location', 'school', 'field_of_study']);

const SEARCH_MS = 8_000;
/** A search starts a moment after the typing, and up to a second later in a background tab. */
const ASK_MS = 2_500;
const UPLOAD_MS = 60_000;

const form = () => document.querySelector<HTMLFormElement>('form#application-form');
const REQUIRED_MARK = 'span[aria-hidden="true"], span.required, svg';
const labelText = (label: Element | null | undefined) => textWithout(label, REQUIRED_MARK);
const isRequired = (...elements: (Element | null)[]) =>
  elements.some((element) => element?.getAttribute('aria-required') === 'true');

function place(id: string, element: Element): Pick<Field, 'meaning' | 'row'> {
  for (const list of ['work', 'education'] as const) {
    const { box, row, meanings } = LISTS[list];
    const own = element.closest(row);
    if (!own) continue;
    const index = [...element.closest(box)!.querySelectorAll(row)].indexOf(own);
    return { meaning: meanings[id.replace(/--?\d+$/, '')] ?? null, row: { list, index } };
  }
  return { meaning: MEANINGS[id] ?? null, row: null };
}

const section = (element: Element) =>
  clean(
    element
      .closest(
        '.eeoc__container, .demographic--container, .education--container, .employment--container',
      )
      ?.querySelector('h2, h3, .body--medium')?.textContent,
  ) || null;

// ---- boxes to tick ----

const boxes = (name: string) =>
  [
    ...(form()?.querySelectorAll<HTMLInputElement>('input[type="checkbox"], input[type="radio"]') ??
      []),
  ].filter((box) => box.name === name);
const boxText = (box: HTMLInputElement) => labelText(box.labels?.[0]);

function boxField(first: HTMLInputElement): Field {
  const all = boxes(first.name);
  const group = first.closest('fieldset');
  const common = {
    id: first.name,
    required: isRequired(group, first) || first.required,
    section: section(first),
    ...place(first.name, first),
  };
  if (!group)
    return {
      ...common,
      question: boxText(first),
      kind: 'yes_no',
      options: [],
      // A box on its own is a consent, except "Current role".
      userOnly: common.meaning !== 'is_current',
      element: first.closest<HTMLElement>('div.checkbox') ?? first,
    };
  const question = labelText(group.querySelector('legend'));
  const options = all.map(boxText);
  return {
    ...common,
    question,
    kind: first.type === 'radio' ? 'choice' : 'multi_choice',
    options,
    userOnly: isForUserOnly(question, true, options),
    element: group,
  };
}

async function tick(name: string, wanted: (box: HTMLInputElement) => boolean): Promise<FillResult> {
  for (const { id } of boxes(name)) {
    const box = document.getElementById(id) as HTMLInputElement | null;
    if (!box || box.checked === wanted(box)) continue;
    box.click();
    await nextTask();
  }
  return done(boxes(name).every((box) => box.checked === wanted(box)));
}

// ---- files ----

const uploadName = (group: Element) =>
  (group.getAttribute('aria-labelledby') ?? '').replace(/^upload-label-/, '');
const uploadGroup = (id: string) =>
  [...(form()?.querySelectorAll<HTMLElement>('.file-upload') ?? [])].find(
    (group) => uploadName(group) === id,
  );
const uploaded = (id: string) =>
  clean(uploadGroup(id)?.querySelector('.file-upload__filename p')?.textContent);

async function upload(id: string, resume: ResumeFile): Promise<FillResult> {
  const input = uploadGroup(id)?.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) return done(uploaded(id) === resume.fileName);
  attach(input, resume);
  await until(
    () => uploaded(id) || uploadGroup(id)?.querySelector('.helper-text--error'),
    UPLOAD_MS,
  );
  return done(uploaded(id) === resume.fileName);
}

// ---- dropdowns ----

const input = (id: string) =>
  document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
const shell = (id: string) => input(id)?.closest('.select-shell');
const menu = (id: string) => shell(id)?.querySelector('.select__menu');
const isLoading = (id: string) =>
  !!shell(id)?.querySelector('.select__loading-indicator, .select__menu-notice--loading');
const shownOptions = (id: string) => [
  ...(menu(id)?.querySelectorAll<HTMLElement>('.select__option') ?? []),
];
const optionTexts = (id: string) => shownOptions(id).map((option) => clean(option.textContent));

/** The list opens and closes on mouseup; click and mousedown do nothing. */
const toggle = (id: string) =>
  input(id)
    ?.closest('.select__control')
    ?.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true }));

async function open(id: string): Promise<boolean> {
  if (!menu(id)) toggle(id);
  return !!(await until(() => menu(id), 3_000));
}

async function close(id: string): Promise<void> {
  if (!menu(id)) return;
  toggle(id);
  await until(() => !menu(id), 500);
}

function chosen(id: string): string[] {
  const values = shell(id)?.querySelectorAll('.select__multi-value__label, .select__single-value');
  return [...(values ?? [])].map((value) => clean(value.textContent)).filter((text) => text !== '');
}

/** Chooses the option for which `is` holds; the list must be open. */
async function choose(id: string, is: (text: string, at: number) => boolean): Promise<FillResult> {
  const options = shownOptions(id);
  const option = options.find((o, at) => is(clean(o.textContent), at));
  if (!option) {
    await close(id);
    return { ok: false, why: 'no_option' };
  }
  const text = clean(option.textContent);
  option.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  // The phone's country shows "+44" for the option "United Kingdom +44".
  const holds = (value: string) => value === text || (id === 'country' && text.endsWith(value));
  // Declining to give a race also declines the question before it, and takes this one away.
  const held = await until(() => !input(id) || chosen(id).some(holds), 2_000);
  await nextTask();
  return done(!!held);
}

async function chooseAll(id: string, wanted: string[]): Promise<FillResult> {
  for (const text of wanted) {
    if (chosen(id).includes(clean(text))) continue;
    if (!(await open(id))) return done(false);
    await until(() => !isLoading(id) && shownOptions(id).length > 0, SEARCH_MS);
    const result = await choose(id, (option) => option === clean(text));
    if (!result.ok) return result;
  }
  return done(wanted.length > 0);
}

/**
 * Types into a searched list and gives what the server finds; the list stays open. Until its answer
 * is in, the list shows earlier finds that fit the words, so a changed list alone proves nothing.
 */
async function search(id: string, words: string): Promise<string[]> {
  let asked = false;
  let answered = false;
  const requests = new PerformanceObserver((list) => {
    answered ||= list
      .getEntries()
      .some(
        ({ name }) =>
          URL.canParse(name) && [...new URL(name).searchParams.values()].includes(words),
      );
  });
  requests.observe({ type: 'resource' });
  type(id, words);
  const isOver = () => {
    asked ||= isLoading(id);
    return answered || (asked && !isLoading(id));
  };
  // No question to the server by then: the list already has all it knows for these words.
  await until(() => asked || isOver(), ASK_MS);
  if (asked) await until(isOver, SEARCH_MS);
  requests.disconnect();
  await until(() => !isLoading(id), 1_000);
  await nextTask();
  await nextTask();
  return optionTexts(id);
}

function type(id: string, text: string): void {
  const element = input(id);
  if (!element) return;
  setValue(element, text);
  emitInput(element);
}

/** Searches for each of `queries` in turn until `pick` finds its option in the list. */
async function searchAndChoose(
  id: string,
  queries: string[],
  pick: (options: string[]) => string | null,
): Promise<FillResult> {
  if (!(await open(id))) return done(false);
  for (const query of queries) {
    const option = pick(await search(id, query));
    if (option !== null) return choose(id, (text) => text === option);
  }
  type(id, '');
  await nextTask();
  await close(id);
  return { ok: false, why: 'no_option' };
}

/** A school's name, however it is spelled: some lists have "The University of York". */
const bare = (name: string) => plain(name).replace(/^the /, '');

// ---- text ----

const digits = (text: string) => text.replace(/\D/g, '');

async function write(id: string, text: string): Promise<FillResult> {
  const element = input(id);
  if (!element || !fits(element, text)) return done(false);
  type(id, text);
  await nextTask();
  const value = input(id)?.value ?? '';
  // The site puts its own spaces in a phone number.
  return done(element.type === 'tel' ? digits(value) === digits(text) : value === text);
}

const done = (ok: boolean): FillResult => (ok ? { ok } : { ok, why: 'refused' });

function questionField(element: HTMLInputElement | HTMLTextAreaElement): Field {
  const { id } = element;
  const { meaning, row } = place(id, element);
  const question = labelText(document.getElementById(`${id}-label`)) || clean(element.ariaLabel);
  const isList = element.matches('.select__input') && !SEARCHED.has(meaning);
  const isMulti = !!element.closest('.select__value-container--is-multi');
  const one = element.type === 'number' ? 'number' : 'text';
  return {
    id,
    question,
    kind: isList
      ? isMulti
        ? 'multi_choice'
        : 'choice'
      : element.tagName === 'TEXTAREA'
        ? 'long_text'
        : one,
    required: isRequired(element),
    options: [],
    meaning,
    row,
    section: section(element),
    userOnly: isForUserOnly(question, isList, []),
    element: element.closest<HTMLElement>('.select__control') ?? element,
  };
}

function fileField(group: HTMLElement): Field {
  const id = uploadName(group);
  return {
    id,
    question: labelText(document.getElementById(`upload-label-${id}`)),
    kind: 'file',
    required: isRequired(group),
    options: [],
    ...place(id, group),
    section: null,
    userOnly: false,
    element: group,
  };
}

/** React's form asks for its upload addresses once it listens; before that, values are lost. */
const listens = () =>
  performance
    .getEntriesByType('resource')
    .some(
      (entry) =>
        entry.name.includes('/uncacheable_attributes/presigned_fields') &&
        (entry as PerformanceResourceTiming).responseEnd > 0,
    );

const submitted = () => !form() && !!document.querySelector('.confirmation');

export const greenhouse: Site = {
  name: 'greenhouse',

  async ready(signal) {
    await until(() => document.readyState !== 'loading', Infinity, signal);
    if (submitted()) return 'submitted';
    if (!form())
      // A closed job leads to the company's list of jobs, with a notice; a closed board to an error.
      return document.querySelector('.flash-contents, .job-board-inactive, .error-message')
        ? 'job_closed'
        : 'no_form';
    if (!(await until(listens, Infinity, signal))) return 'no_form';
    await nextTask();
    await nextTask();
    return 'form';
  },

  async openRows(counts) {
    // The site puts the focus in a new row, and would take that for the user's.
    const over = new AbortController();
    addEventListener('focusin', (event) => event.stopImmediatePropagation(), {
      capture: true,
      signal: over.signal,
    });
    for (const list of ['work', 'education'] as const) {
      const { box, row } = LISTS[list];
      const rows = () => form()?.querySelectorAll(`${box} ${row}`).length ?? 0;
      while (rows() > 0 && rows() < counts[list]) {
        const add = form()?.querySelector<HTMLElement>(`${box} button.add-another-button`);
        const before = rows();
        if (!add) break;
        press(add);
        if (!(await until(() => rows() > before, 2_000))) break;
        await nextTask();
      }
    }
    await nextTask();
    over.abort();
  },

  fields() {
    const found: Field[] = [];
    const named = new Set<string>();
    const all = form()?.querySelectorAll<HTMLElement>('input, textarea, .file-upload') ?? [];
    for (const element of all) {
      if (element.matches('.file-upload')) found.push(fileField(element));
      // Inside a file question, the phone's country search, or react-select's own hidden input.
      if (element.closest('.file-upload, .iti__search-input, [aria-hidden="true"]')) continue;
      const control = element as HTMLInputElement | HTMLTextAreaElement;
      // "Current role" turns the row's end date off.
      if (control.disabled || control.type === 'hidden' || control.type === 'file') continue;
      if (control.type !== 'checkbox' && control.type !== 'radio') {
        if (control.id) found.push(questionField(control));
      } else if (!named.has(control.name)) {
        named.add(control.name);
        found.push(boxField(control as HTMLInputElement));
      }
    }
    return found.filter((field) => field.question !== '');
  },

  async options({ id, options }) {
    if (options.length > 0 || !shell(id)) return options;
    if (!(await open(id))) return [];
    await until(() => !isLoading(id) && shownOptions(id).length > 0, SEARCH_MS);
    const texts = optionTexts(id);
    await close(id);
    return texts;
  },

  async fill(field, answer, resume) {
    const { id, meaning, question } = field;
    if (field.kind === 'file')
      return answer.kind === 'resume' && resume ? upload(id, resume) : done(false);
    if (boxes(id).length > 0) {
      if (answer.kind === 'checked') return tick(id, () => answer.checked);
      if (answer.kind !== 'options' || field.options.length === 0) return done(false);
      const wanted = answer.options.map(clean);
      if (!wanted.every((text) => field.options.includes(text)))
        return { ok: false, why: 'no_option' };
      return tick(id, (box) => wanted.includes(boxText(box)));
    }
    if (shell(id)) return fillList(id, meaning, answer);
    if (answer.kind === 'text') return write(id, answer.text);
    if (answer.kind !== 'date') return done(false);
    const isYear = meaning === 'start_year' || meaning === 'end_year';
    return write(id, isYear ? answer.date.slice(0, 4) : writeDate(answer.date, question));
  },

  read({ id, kind }) {
    if (kind === 'file') return [uploaded(id)].filter((name) => name !== '');
    const ticked = boxes(id);
    if (ticked.length > 0) return ticked.filter((box) => box.checked).map(boxText);
    if (shell(id)) return chosen(id);
    return [input(id)?.value ?? ''].filter((value) => value !== '');
  },

  // Mostly waiting for the site's server, each in its own list.
  overlaps: ({ meaning }) => SEARCHED.has(meaning),

  // "Current role" turns the end date off. The phone's number, with its country's code, also sets the
  // phone's country, while choosing that country by hand makes the page focus the number. The CV goes
  // alone, after the rest: an answer given while it was sent was once seen to take it off the form,
  // with its name still on the page.
  order: ({ kind, meaning }) =>
    kind === 'file' ? 1 : meaning === 'is_current' || meaning === 'phone' ? -1 : 0,

  next: () => null,
  submit: () =>
    form()?.querySelector<HTMLElement>('.application--submit button[type="submit"]') ?? null,
  submitted,
};

async function fillList(id: string, meaning: Meaning | null, answer: Answer): Promise<FillResult> {
  if (answer.kind === 'date') {
    if (meaning !== 'start_month' && meaning !== 'end_month') return done(false);
    // By its place in the list: the names follow the posting's language.
    const month = Number(answer.date.slice(5, 7)) - 1;
    return (await open(id)) ? choose(id, (_, at) => at === month) : done(false);
  }
  if (answer.kind === 'text' && meaning === 'location') {
    const city = answer.place ?? cityFrom(answer.text);
    if (!city) return { ok: false, why: 'no_option' };
    return searchAndChoose(id, [...cityQueries(city), answer.text], (options) =>
      pickCity(options, city),
    );
  }
  const wanted =
    answer.kind === 'options' ? answer.options : answer.kind === 'text' ? [answer.text] : [];
  if (!SEARCHED.has(meaning)) return chooseAll(id, wanted);
  const name = wanted[0];
  if (name === undefined) return done(false);
  return searchAndChoose(
    id,
    [name],
    (options) => options.find((option) => bare(option) === bare(name)) ?? null,
  );
}
