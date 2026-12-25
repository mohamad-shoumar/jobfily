import { press, RefusedToPress } from '../form/safety';
import type { FillResult, FormAddress, Meaning, PageKind, Site } from '../form/types';
import { SAVE, type Outcome } from './ashby-calls';
import {
  C,
  closeList,
  field,
  onLists,
  openDropdown,
  pick,
  QUESTION,
  save,
  search,
  wanted,
  watch,
  type Parts,
  type Widget,
} from './ashby-page';
import { education, saveSchool, schoolBoxes } from './ashby-schools';
import { cityFrom, pickHome } from './city';
import { matches, searches } from './match';
import { giveFile, inTurn, leave, text, turn, type, until } from './react';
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

/** Opens on the form itself: the posting's link shows the job text first. */
export const ashbyAddress: FormAddress = (job) =>
  `https://jobs.ashbyhq.com/${encodeURIComponent(job.boardSlug)}/${encodeURIComponent(job.externalId)}/application`;

const TRIES = 4;
const PAGE_MS = 60_000;

const onUploads = inTurn();

/** Dropdown options seen so far, by field. */
const known = new Map<string, string[]>();
/** Fields whose answer is on the page but did not reach Ashby. */
const unsaved = new Set<string>();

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
      }, box);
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
      const city = answer.place ?? cityFrom(answer.text);
      if (!city) return 'no_option';
      if (!again && input.value !== '' && pickHome([input.value], city) !== null) return 'saved';
      const outcome = await search(input, searches(answer.text, city), (labels) => {
        const home = pickHome(labels, city);
        return home === null ? null : labels.indexOf(home);
      });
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
        const sent = await watch().beside(() => {
          giveFile(input, name, resume.bytes);
          return Promise.race([told(), over()]);
        });
        if (sent !== 'saved') return 'limited';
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

  // "Still a student" takes the end date away. The CV, the slowest, is sent beside the rest.
  order: ({ meaning }) => (meaning === 'end_date' ? 1 : 0),

  next: () => null,
  submit: () =>
    document.querySelector<HTMLElement>(`button.${C}-submit-button, .${C}-submit-button button`),
  submitted,
};
