import type {
  Answer,
  Field,
  FillResult,
  FormAddress,
  Meaning,
  PageKind,
  ResumeFile,
  Site,
} from '../form/types';
import { press, RefusedToPress } from '../form/safety';
import { AshbyCalls, SAVE, type Outcome } from './ashby-calls';
import { matches, pickPlace, searches, type Place } from './match';
import { choose, giveFile, inTurn, leave, text, turn, type, until } from './react';
import { isUserOnly } from './user-only';

/**
 * Ashby's application form (jobs.ashbyhq.com). What shapes this file:
 * - The page saves each answer to Ashby as it changes, and submitting sends only the draft's number:
 *   an answer is in only once its save came back (AshbyCalls).
 * - There is no <form>, and every button is type=submit, Yes and No included.
 * - A second click on a chosen option clears it.
 * - A question is whatever carries data-field-path. The box "Autofill from resume" does not, and is
 *   never touched: it has the site fill the form its own way, over our answers.
 */

const C = 'ashby-application-form';
const QUESTION = '[data-field-path]';

/** Opens on the form itself: the posting's link shows the job text first. */
export const ashbyAddress: FormAddress = (job) =>
  `https://jobs.ashbyhq.com/${encodeURIComponent(job.boardSlug)}/${encodeURIComponent(job.externalId)}/application`;

/** How setting one field once ended. limited: worth another try. */
type Result = Outcome | 'no_option' | 'refused';

interface Widget {
  field: Field;
  read(): string[];
  /** `again`: the page shows this answer but Ashby did not get it, so the page must send it once more. */
  set(answer: Answer, resume: ResumeFile | null, again: boolean): Promise<Result>;
}

const TRIES = 4;
const PAGE_MS = 60_000;

const onLists = inTurn(); // one list open at a time
const onUploads = inTurn();
const onEducation = inTurn(); // each change saves the whole list, so the saves must not overtake each other

let calls: AshbyCalls | null = null;
const watch = () => (calls ??= new AshbyCalls());

/** Dropdown options seen so far, by field. */
const known = new Map<string, string[]>();
/** Fields whose answer is on the page but did not reach Ashby. */
const unsaved = new Set<string>();

async function save(make: () => Promise<void> | void): Promise<Outcome> {
  const change = await watch().change(make);
  return change ? watch().outcome(change) : 'silent';
}

// Lists that open over the page: dropdowns, places, schools.

const popup = () => document.querySelector<HTMLElement>(`.${C}-input-autocomplete-popup`);
const popupOptions = () => [...(popup()?.querySelectorAll<HTMLElement>('[role=option]') ?? [])];

/** The open list's options once they are loaded; empty when the site found nothing. */
function loadedOptions(): HTMLElement[] | null {
  const list = popup();
  if (!list || list.matches('[data-loading]') || list.querySelector('[data-loading]')) return null;
  const options = popupOptions();
  const empty = list.matches('[data-empty]') || list.querySelector('[data-empty]') !== null;
  return options.length > 0 || empty ? options : null;
}

/** Closes the open list. Text typed for a search and not picked is put back by the page. */
async function closeList(input: HTMLInputElement): Promise<void> {
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await leave(input);
  await until(() => (popup() ? null : true), 1000);
}

/** Clicks the option `find` returns, and waits for the list to go. */
async function pick(
  find: () => Promise<HTMLElement | null> | HTMLElement | null,
  after?: () => Promise<void>,
) {
  const change = await watch().change(async () => {
    const option = await find();
    if (!option) return false;
    option.click();
    await turn();
    await after?.();
    return true;
  });
  if (change) await until(() => (popup() ? null : true), 2000);
  return change;
}

const SEARCH = /^Api(?:AutocompleteGeoLocation|SearchSchool\w*)$/;

/** Searches a list that Ashby's server fills (places, schools), and picks the option `find` returns. */
function search(
  input: HTMLInputElement,
  queries: string[],
  find: (labels: string[]) => number | null,
  after?: () => Promise<void>,
): Promise<Result> {
  return onLists(async () => {
    const found = () => {
      const options = loadedOptions() ?? [];
      const at = find(options.map(optionLabel));
      return at === null ? null : options[at]!;
    };
    for (const query of queries) {
      await watch().room();
      const from = performance.now();
      // Typing what the box already holds is no change to the page.
      await type(input, input.value === query ? `${query} ` : query);
      const options = await until(loadedOptions, 8000);
      if (found()) {
        // Looked up again when its turn comes: the list may have been drawn anew.
        const change = await pick(found, after);
        return change ? watch().outcome(change) : 'limited';
      }
      await closeList(input);
      if (options?.length) continue;
      await watch().since(SEARCH, from, 1000);
      if (watch().turnedAway(SEARCH, from)) return 'limited';
    }
    return 'no_option';
  });
}
/** A school's option also holds its country and web address; the name comes first. */
const optionLabel = (option: HTMLElement) => text(option.querySelector('span') ?? option);

async function openDropdown(input: HTMLInputElement): Promise<HTMLElement[]> {
  const opener = input.nextElementSibling;
  if (!popup() && opener instanceof HTMLElement) press(opener);
  return (await until(loadedOptions, 3000)) ?? [];
}

// One function per kind of question.

type Parts = Pick<Field, 'id' | 'question' | 'required' | 'section' | 'element'>;

function field(parts: Parts, kind: Field['kind'], more: Partial<Field> = {}): Field {
  const options = more.options ?? [];
  return {
    ...parts,
    kind,
    options,
    meaning: null,
    row: null,
    userOnly: isUserOnly(parts.question, options),
    ...more,
  };
}

/** The one or more options an answer names. */
function wanted(answer: Answer): string[] | null {
  if (answer.kind === 'options') return answer.options;
  return answer.kind === 'text' ? [answer.text] : null;
}

function textBox(
  parts: Parts,
  box: HTMLInputElement | HTMLTextAreaElement,
  meaning: Meaning | null,
): Widget {
  const number = box.type === 'number';
  const kind = box instanceof HTMLTextAreaElement ? 'long_text' : number ? 'number' : 'text';
  return {
    field: field(parts, kind, { meaning }),
    read: () => (box.value === '' ? [] : [box.value]),
    async set(answer, _resume, again) {
      if (answer.kind !== 'text') return 'refused';
      const value = number ? answer.text.replace(/[\s,]/g, '') : answer.text;
      if (number && !/^-?\d+(?:\.\d+)?$/.test(value)) return 'refused';
      if (!again && box.value === value) return 'saved';
      let bad = false;
      const outcome = await save(async () => {
        await type(box, value);
        // The page checks a web address as it is typed, and does not send a bad one.
        bad = parts.element.querySelector('[class*="_validationError_"]') !== null;
        if (bad) await type(box, '');
        await leave(box);
        // A number is taken over on leaving, and sent on leaving again.
        if (number) await leave(box);
      });
      if (bad) return 'refused';
      const kept = number ? Number(box.value) === Number(value) : sameText(box.value, value);
      return outcome === 'saved' && !kept ? 'refused' : outcome;
    },
  };
}
const sameText = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

function dateBox(parts: Parts, box: HTMLInputElement): Widget {
  return {
    field: field(parts, 'date'),
    read: () => (box.value === '' ? [] : [box.value]),
    async set(answer, _resume, again) {
      const [, year, month, day] =
        (answer.kind === 'date' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(answer.date)) || [];
      if (!year) return 'refused';
      // The one way of writing a date this box reads as that day, in every time zone.
      const value = `${month}/${day}/${year}`;
      if (!again && box.value === value) return 'saved';
      const outcome = await save(async () => {
        if (again) await type(box, '');
        await type(box, value);
      });
      return outcome === 'saved' && box.value !== value ? 'refused' : outcome;
    },
  };
}

function yesNo(parts: Parts): Widget {
  const buttons = [...parts.element.querySelectorAll<HTMLElement>('button[data-option]')];
  const pressed = (b: HTMLElement) => b.getAttribute('aria-pressed') === 'true';
  return {
    field: field(parts, 'yes_no', { options: buttons.map(text) }),
    read: () => buttons.filter(pressed).map(text),
    async set(answer, _resume, again) {
      const label =
        answer.kind === 'checked' ? (answer.checked ? 'yes' : 'no') : wanted(answer)?.[0];
      const button = buttons.find(
        (b) => matches(text(b), label) || matches(b.dataset.option!, label),
      );
      if (!button) return 'no_option';
      if (pressed(button) && !again) return 'saved';
      const outcome = await save(async () => {
        if (pressed(button)) {
          press(button); // clears it
          await turn();
        }
        press(button);
      });
      return outcome === 'saved' && !pressed(button) ? 'refused' : outcome;
    },
  };
}

/** Radios (one choice) and boxes (several). */
function choices(parts: Parts, group: 'radio-group' | 'checkbox-group'): Widget {
  const options = [...parts.element.querySelectorAll(`.${C}-input-${group}-option`)].flatMap(
    (option) => {
      const input = option.querySelector('input');
      return input ? [{ input, label: text(option.querySelector('label')) }] : [];
    },
  );
  const labels = options.map((o) => o.label);
  const one = group === 'radio-group';
  // A single box is always a promise or a permission: "I agree", "I understand", "Yes, write to me".
  const agreement = options.length === 1;
  return {
    field: field(parts, one ? 'choice' : 'multi_choice', {
      options: labels,
      userOnly: agreement || isUserOnly(parts.question, labels),
    }),
    read: () => options.filter((o) => o.input.checked).map((o) => o.label),
    async set(answer, _resume, again) {
      const names = wanted(answer);
      if (!names) return 'refused';
      const chosen = new Set(names.map((name) => options.find((o) => matches(o.label, name))));
      if (names.length === 0 || chosen.has(undefined) || (one && chosen.size > 1))
        return 'no_option';
      let outcome: Outcome = 'saved';
      const click = async (input: HTMLInputElement) => {
        outcome = await save(() => input.click());
      };
      if (again) {
        // Take one back, so that choosing it sends the answer once more.
        const first = options.find((o) => o.input.checked && chosen.has(o));
        if (first) await click(first.input);
      }
      // Each click saves the whole list, so the next one waits for it.
      for (const option of options) {
        const off = one && !chosen.has(option);
        if (off || option.input.checked === chosen.has(option)) continue;
        await click(option.input);
        if (outcome !== 'saved') return outcome;
      }
      return options.every((o) => o.input.checked === chosen.has(o)) ? outcome : 'refused';
    },
  };
}

/** One choice of more than eight: a list that exists only while it is open. */
function dropdown(parts: Parts, input: HTMLInputElement): Widget {
  return {
    field: field(parts, 'choice', { options: known.get(parts.id) ?? [] }),
    read: () => (input.value === '' ? [] : [input.value.trim()]),
    async set(answer, _resume, again) {
      const name = wanted(answer)?.[0];
      if (name === undefined) return 'refused';
      if (!again && matches(input.value, name)) return 'saved';
      if (again) await save(() => type(input, ''));
      const picked = await onLists(async () => {
        const change = await pick(async () => {
          const options = await openDropdown(input);
          return options.find((o) => matches(text(o), name)) ?? null;
        });
        if (!change) await closeList(input);
        return change;
      });
      if (!picked) return 'no_option';
      const outcome = await watch().outcome(picked);
      return outcome === 'saved' && !matches(input.value, name) ? 'refused' : outcome;
    },
  };
}

function placeSearch(parts: Parts, input: HTMLInputElement, meaning: Meaning | null): Widget {
  return {
    field: field(parts, 'text', { meaning }),
    read: () => (input.value === '' ? [] : [input.value.trim()]),
    async set(answer, _resume, again) {
      if (answer.kind !== 'text') return 'refused';
      const place: Place = { text: answer.text, ...answer.place };
      if (!again && input.value !== '' && pickPlace([input.value], place) !== null) return 'saved';
      const outcome = await search(input, searches(place), (labels) => pickPlace(labels, place));
      return outcome === 'saved' && input.value === '' ? 'refused' : outcome;
    },
  };
}

const UPLOAD_MS = 60_000;
const TOLD = /^Api(?:SetFormValueToFile|AddManyFilesToFormValue)$/;

function fileBox(parts: Parts, input: HTMLInputElement, meaning: Meaning | null): Widget {
  const { element } = parts;
  const names = () => [...element.querySelectorAll(`.${C}-input-file-item-name`)].map(text);
  const there = (name: string) => names().includes(name);
  /** The button to remove a file is there only while nothing is being uploaded. */
  const idle = () => element.querySelector(`.${C}-input-file-item-delete`) !== null;
  return {
    field: field(parts, 'file', { meaning }),
    read: names,
    set: (answer, resume, again) =>
      onUploads(async () => {
        if (answer.kind !== 'resume' || !resume) return 'refused';
        const name = resume.fileName;
        if (!again && names().length > 0) return there(name) ? 'saved' : 'refused';
        await watch().room();
        const from = performance.now();
        giveFile(input, name, resume.bytes);
        // Three calls: ask for a place, send the file there, tell the form. The name shows on the page
        // from the start, and stays when the upload fails: only the third call counts.
        const told = async () => {
          const place = await watch().since(/^ApiCreateFileUploadHandle$/, from, UPLOAD_MS);
          return place === 'saved' ? watch().since(TOLD, from, UPLOAD_MS) : place;
        };
        const over = async () => {
          if (again) await until(() => (idle() ? null : true), 1000);
          await until(() => (there(name) && idle() ? true : null), UPLOAD_MS);
          return watch().since(TOLD, from, 2000);
        };
        if ((await Promise.race([told(), over()])) !== 'saved') return 'limited';
        // The answer to a save sent before this one can still take the file off the page.
        await watch().settled();
        return there(name) ? 'saved' : 'limited';
      }),
  };
}

/** Ashby's permission to write by SMS or WhatsApp, drawn inside the phone question. */
function messageConsents(parts: Parts): Widget[] {
  return ['smsConsent', 'whatsAppConsent'].flatMap((name) => {
    const inputs = [...parts.element.querySelectorAll<HTMLInputElement>(`input[name=${name}]`)];
    const item = inputs[0]?.closest<HTMLElement>('li') ?? inputs[0]?.parentElement;
    if (!item) return [];
    const label = (input: HTMLInputElement) => text(input.closest('label'));
    const about = text(element(parts, `.${C}-texting-consent-description p`));
    return [
      {
        field: field(
          {
            ...parts,
            id: `${parts.id}#${name}`,
            question: [text(item.querySelector('p')), about].filter(Boolean).join(': '),
            required: false,
            element: item,
          },
          'choice',
          { options: inputs.map(label), userOnly: true },
        ),
        read: () => inputs.filter((i) => i.checked).map(label),
        set: () => Promise.resolve('refused' as const),
      },
    ];
  });
}
const element = (parts: Parts, selector: string) => parts.element.querySelector(selector);

// The schools list: several questions in one, once per school.

const schoolBoxes = (question: HTMLElement) => {
  const entries = [...question.querySelectorAll<HTMLElement>(`.${C}-input-education-entry`)];
  return entries.length > 0 ? entries : [question]; // no box around the only one
};
const part = (box: HTMLElement, name: string) =>
  box.querySelector<HTMLInputElement>(`input[id$="-${name}"]`);
const partLabel = (box: HTMLElement, name: string) => box.querySelector(`label[for$="-${name}"]`);

/** Has the page save the list now; by itself it does so a moment after the last change. */
async function saveNow(box: HTMLElement): Promise<void> {
  const typed = part(box, 'degree') ?? part(box, 'major');
  if (typed) await leave(typed);
  // Nothing to leave: hold the line until that moment has passed, so the save is taken for this one's.
  else await watch().since(SAVE, performance.now(), 3000);
}

const saveSchool = (box: HTMLElement, make: () => Promise<void>) =>
  onEducation(() =>
    save(async () => {
      await make();
      await saveNow(box);
    }),
  );

function education(parts: Parts): Widget[] {
  return schoolBoxes(parts.element).flatMap((box, index) => {
    const row = { list: 'education' as const, index };
    const own = (name: string, required = false): Parts => ({
      ...parts,
      id: `${parts.id}#${index}.${name}`,
      question: text(partLabel(box, name)) || parts.question,
      section: parts.question,
      required,
      element: (partLabel(box, name)?.parentElement as HTMLElement | null) ?? box,
    });
    const widgets: Widget[] = [];

    const school = box.querySelector<HTMLInputElement>('input[role=combobox]');
    if (school)
      widgets.push({
        field: field(own('school', parts.required), 'text', { meaning: 'school', row }),
        read: () => (school.value === '' ? [] : [school.value]),
        async set(answer, _resume, again) {
          if (answer.kind !== 'text') return 'refused';
          if (!again && matches(school.value, answer.text)) return 'saved';
          const named = (labels: string[]) => {
            const at = labels.findIndex((label) => matches(label, answer.text));
            return at < 0 ? null : at;
          };
          return onEducation(() => search(school, [answer.text], named, () => saveNow(box)));
        },
      });

    for (const [name, meaning] of [
      ['degree', 'degree'],
      ['major', 'field_of_study'],
    ] as const) {
      const input = part(box, name);
      if (!input) continue;
      widgets.push({
        field: field(own(name), 'text', { meaning, row }),
        read: () => (input.value === '' ? [] : [input.value]),
        set: async (answer, _resume, again) => {
          if (answer.kind !== 'text') return 'refused';
          if (!again && input.value === answer.text) return 'saved';
          return saveSchool(box, () => type(input, answer.text));
        },
      });
    }

    for (const [name, meaning] of [
      ['startDate', 'start_date'],
      ['endDate', 'end_date'],
    ] as const) {
      const selects = () => [
        ...(partLabel(box, name)?.parentElement?.querySelectorAll('select') ?? []),
      ];
      const [month, year] = selects();
      if (!month || !year || year.disabled) continue;
      widgets.push({
        field: field(own(name), 'date', { meaning, row }),
        read: () =>
          year.value === '' ? [] : [`${text(month.selectedOptions[0])} ${year.value}`.trim()],
        async set(answer) {
          const [, y, m] = (answer.kind === 'date' && /^(\d{4})-(\d{2})/.exec(answer.date)) || [];
          if (!y) return 'refused';
          const has = (select: HTMLSelectElement, value: string) =>
            [...select.options].some((o) => o.value === value && !o.disabled);
          if (!has(year, y) || !has(month, String(Number(m)))) return 'no_option';
          const outcome = await saveSchool(box, async () => {
            // Year first: choosing one fills the other with today's.
            await choose(year, y);
            await choose(month, String(Number(m)));
          });
          const kept = year.value === y && Number(month.value) === Number(m);
          return outcome === 'saved' && !kept ? 'refused' : outcome;
        },
      });
    }

    const current = part(box, 'isCurrent');
    if (current)
      widgets.push({
        field: field(own('isCurrent'), 'yes_no', {
          meaning: 'is_current',
          row,
          options: ['Yes', 'No'],
        }),
        read: () => (current.checked ? ['Yes'] : []),
        async set(answer, _resume, again) {
          const checked =
            answer.kind === 'checked' ? answer.checked : matches('yes', wanted(answer)?.[0]);
          if (!again && current.checked === checked) return 'saved';
          return saveSchool(box, async () => {
            if (current.checked !== checked) current.click();
            await turn();
          });
        },
      });
    return widgets;
  });
}

const MEANINGS: Record<string, Meaning> = {
  _systemfield_name: 'full_name',
  _systemfield_email: 'email',
  _systemfield_resume: 'resume',
  _systemfield_location: 'location',
  _systemfield_eeoc_gender: 'gender',
  _systemfield_eeoc_race: 'ethnicity',
  _systemfield_eeoc_veteran_status: 'veteran',
};

function widgetsOf(question: HTMLElement): Widget[] {
  const has = <E extends HTMLElement>(selector: string) => question.querySelector<E>(selector);
  const title = has(`.${C}-question-title`);
  const help = has(`.${C}-question-description`);
  const section = question.closest(`.${C}-section-container`);
  const option = has(`.${C}-input-checkbox-group-option-label`);
  const parts: Parts = {
    id: question.dataset.fieldEntryId ?? question.dataset.fieldPath!,
    // Some have no title: then the text under it, or the box's own words, is the question.
    question: (text(title) || text(help) || text(option)).slice(0, 1000),
    required: /(?:^|\s)_required_/.test(title?.className ?? ''),
    section: text(section?.querySelector(`.${C}-section-header-title`)) || null,
    element: question,
  };
  if (parts.question === '') return [];
  const meaning = MEANINGS[question.dataset.fieldPath!] ?? null;
  const typed = (widget: Widget): Widget => ({
    ...widget,
    field: { ...widget.field, meaning: widget.field.meaning ?? meaning },
  });

  if (has(`input[placeholder="Search schools..."]`)) return education(parts);
  const file = has<HTMLInputElement>('input[type=file]');
  if (file) return [fileBox(parts, file, meaning)];
  if (has(`.${C}-input-yesno`)) return [typed(yesNo(parts))];
  if (has(`.${C}-input-radio-group`)) return [typed(choices(parts, 'radio-group'))];
  if (has(`.${C}-input-checkbox-group`)) return [typed(choices(parts, 'checkbox-group'))];
  const date = has<HTMLInputElement>(`input.${C}-input-date`);
  if (date) return [dateBox(parts, date)];
  const list = has<HTMLInputElement>(`input.${C}-input-autocomplete`);
  // Both look the same; only the dropdown sits in a <fieldset>.
  if (list)
    return has('fieldset') ? [typed(dropdown(parts, list))] : [placeSearch(parts, list, meaning)];
  const box =
    has<HTMLTextAreaElement>('textarea') ??
    has<HTMLInputElement>(
      'input:is([type=text], [type=email], [type=tel], [type=url], [type=number])',
    );
  if (!box) return []; // a rich-text editor or a 0-10 rating: never met, left to the user
  const said = { email: 'email' as const, tel: 'phone' as const }[box.type];
  return [textBox(parts, box, meaning ?? said ?? null), ...messageConsents(parts)];
}

const widgets = () => [...document.querySelectorAll<HTMLElement>(QUESTION)].flatMap(widgetsOf);
const widget = (id: string) => widgets().find((w) => w.field.id === id);

/** reCAPTCHA sits unseen on every form; only a challenge on show is a check. */
function botCheck(): boolean {
  const frame = document.querySelector('iframe[title^="recaptcha challenge"]');
  if (!frame) return false;
  const { width, height, top } = frame.getBoundingClientRect();
  return (
    width > 100 && height > 100 && top > -height && getComputedStyle(frame).visibility !== 'hidden'
  );
}

const submitted = () => document.querySelector(`.${C}-success-container`) !== null;

function pageKind(): PageKind | null {
  if (submitted()) return 'submitted';
  if (document.querySelector(`.${C}-container ${QUESTION}`))
    return botCheck() ? 'bot_check' : 'form';
  const heading = [...document.querySelectorAll('h1')].map(text);
  return heading.some((h) => /^(?:job|page) not found$/i.test(h)) ? 'job_closed' : null;
}

export const ashby: Site = {
  name: 'ashby',
  overlaps: true,

  async ready(signal) {
    const started = watch();
    // Turned away (too many requests), the page shows an error in the form's place, for good.
    const noForm = async (): Promise<PageKind> => {
      const asked = await started.since(/^ApiJobPosting$/, 0, PAGE_MS);
      return asked === 'limited' ? 'no_form' : new Promise<never>(() => {});
    };
    const page = await Promise.race([until(pageKind, PAGE_MS, signal), noForm()]);
    // The schools list saves itself, still empty, right after it appears.
    if (page === 'form' && widgets().some((w) => w.field.row)) await started.since(SAVE, 0, 2000);
    return page ?? 'no_form';
  },

  async openRows({ education: rows }) {
    for (const question of document.querySelectorAll<HTMLElement>(QUESTION)) {
      const add = question.querySelector<HTMLButtonElement>(
        `button.${C}-input-education-add, .${C}-input-education-add button`,
      );
      if (!add) continue;
      const count = () => question.querySelectorAll(`.${C}-input-education-entry`).length;
      const before = count();
      while (count() < rows) {
        // Grey while something is being saved, and for good at the form's limit.
        if (!(await until(() => (add.disabled ? null : true), 2500))) break;
        const had = count();
        press(add);
        if (!(await until(() => (count() > had ? true : null), 2000))) break;
      }
      if (count() > before) await saveSchool(schoolBoxes(question)[0]!, turn);
    }
  },

  fields: () => widgets().map((w) => w.field),

  async options(of) {
    const input = widget(of.id)?.field.element.querySelector<HTMLInputElement>(
      `fieldset input.${C}-input-autocomplete`,
    );
    if (!input) return widget(of.id)?.field.options ?? [];
    if (!known.has(of.id))
      await onLists(async () => {
        const options = (await openDropdown(input)).map(text);
        await closeList(input);
        if (options.length > 0) known.set(of.id, options);
      });
    return known.get(of.id) ?? [];
  },

  async fill({ id }, answer, resume): Promise<FillResult> {
    try {
      for (let tried = 0; tried < TRIES; tried++) {
        const target = widget(id);
        if (!target || target.field.userOnly) break;
        const again = unsaved.has(id);
        unsaved.add(id);
        const result = await target.set(answer, resume, again);
        if (result !== 'limited' && result !== 'silent') unsaved.delete(id);
        if (result === 'saved') return { ok: true };
        if (result === 'no_option') return { ok: false, why: 'no_option' };
        if (result !== 'limited') break;
      }
    } catch (error) {
      if (!(error instanceof RefusedToPress)) throw error;
    }
    return { ok: false, why: 'refused' };
  },

  read: ({ id }) => widget(id)?.read() ?? [],

  order({ meaning }) {
    if (meaning === 'resume') return -1; // the slowest, and it runs beside the rest
    return meaning === 'end_date' ? 1 : 0; // "still a student" takes the end date away
  },

  next: () => null,
  submit: () =>
    document.querySelector<HTMLElement>(`button.${C}-submit-button, .${C}-submit-button button`),
  submitted,
};
