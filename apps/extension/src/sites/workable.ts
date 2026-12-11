import { RefusedToPress } from '../form/safety';
import type { Field, FormAddress, Meaning, PageKind, Site } from '../form/types';
import { matches } from './match';
import { giveFile, inTurn, text, until } from './react';
import { isUserOnly } from './user-only';
import {
  blockOf,
  blocks,
  choicesOf,
  closeCalendar,
  FORM,
  form,
  hasError,
  key,
  keyOf,
  onPage,
  setChoices,
  setDate,
  textSetter,
  wanted,
  type Find,
  type Widget,
} from './workable-page';
import { isList, rowsOf, startRows } from './workable-rows';

/**
 * Workable's application forms: one page, kept in the browser until it is submitted. Every question
 * has a lasting key in `data-ui`; the elements themselves are drawn anew all the time, so they are
 * looked up again before each use. Class names are scrambled and say nothing.
 */

const onUploads = inTurn();

/** The options of the dropdowns opened so far: a closed one does not show them. */
const known = new Map<string, string[]>();
/** The address the site guessed from the visitor's connection: not an answer. */
let guessed: string | null = null;

const MEANINGS: Record<string, Meaning> = {
  firstname: 'first_name',
  lastname: 'last_name',
  email: 'email',
  phone: 'phone',
  address: 'location',
  resume: 'resume',
  cover_letter: 'cover_letter',
};

function widgetOf(block: HTMLElement): Widget | null {
  const id = keyOf(block);
  const strong = block.querySelector('[id$="_label"] strong');
  const boxes = choicesOf(block);
  const consent = !strong && boxes.length === 1;
  // Without a label: boxes put there to catch the browser's own autofill. Not to be filled.
  if (id === null || (!strong && !consent)) return null;
  const question = (consent ? boxes[0]!.label : text(strong)).slice(0, 1000);
  const here = () => blockOf(id);
  const has = (selector: string) => block.querySelector(selector) !== null;
  const section = block.closest('[data-ui="section"]')?.querySelector('[id$="_section_name"]');

  const widget = (
    kind: Field['kind'],
    read: () => string[],
    set: Widget['set'],
    more: Partial<Field> = {},
  ): Widget => {
    const options = more.options ?? [];
    return {
      read,
      set,
      field: {
        id,
        question,
        kind,
        // "required" on the inputs themselves goes away once they are answered.
        required:
          consent ||
          text(strong!.closest('[id$="_label"]')!.parentElement!.parentElement).startsWith('*'),
        options,
        meaning: MEANINGS[id] ?? null,
        row: null,
        section: text(section) || null,
        userOnly: consent || isUserOnly(question, options),
        element: block,
        ...more,
      },
    };
  };
  const find: Find = () => here()?.querySelector('input:not([aria-hidden]), textarea') ?? null;
  const typed = () => {
    const value = find()?.value ?? '';
    return value === '' ? [] : [value];
  };

  if (has('input[type=file]')) return fileBox(widget, id);
  if (has('input[type=tel]')) {
    const phone: Find = () => here()?.querySelector('input[type=tel]') ?? null;
    return widget(
      'text',
      () => {
        const value = phone()?.value ?? '';
        const country = text(here()?.querySelector('.iti__selected-dial-code'));
        return value === '' ? [] : [value.startsWith('+') ? value : `${country} ${value}`.trim()];
      },
      unmarked(textSetter(phone, 'phone'), here),
    );
  }
  // Before the lists: an open calendar holds lists of months and years.
  if (has('[data-ui="calendar-icon"]'))
    return widget('date', typed, async (answer) => {
      if (answer.kind !== 'date') return 'refused';
      const kept = (await setDate(find, answer.date)) && (await closeCalendar(find, answer.date));
      return kept && !hasError(here()) ? 'ok' : 'refused';
    });
  if (has('[data-input-type="select"]')) return dropdown(widget, id);
  if (boxes.length > 0) {
    const one = boxes[0]!.input.type === 'radio';
    const yesNo = one && boxes.every((c) => /^(?:true|false)$/.test(c.input.value));
    return widget(
      yesNo ? 'yes_no' : one ? 'choice' : 'multi_choice',
      () => choicesOf(here()).flatMap((c) => (c.on ? [c.label] : [])),
      (answer) => setChoices(() => choicesOf(here()), answer, one),
      { options: boxes.map((c) => c.label) },
    );
  }
  const kind = has('textarea') ? 'long_text' : has('input[texts]') ? 'number' : 'text';
  const set = unmarked(textSetter(find, kind), here);
  if (id !== 'address') return widget(kind, typed, set);
  return widget(
    kind,
    () => typed().filter((value) => value !== guessed),
    (answer, resume) => {
      guessed = null;
      return set(answer, resume);
    },
  );
}

/** A value the site marks as wrong is not taken. */
const unmarked =
  (set: Widget['set'], here: () => HTMLElement | null): Widget['set'] =>
  async (answer, resume) => {
    const outcome = await set(answer, resume);
    return outcome === 'ok' && hasError(here()) ? 'refused' : outcome;
  };

type Make = (
  kind: Field['kind'],
  read: () => string[],
  set: Widget['set'],
  more?: Partial<Field>,
) => Widget;

function fileBox(widget: Make, id: string): Widget {
  const name = () => text(blockOf(id)?.querySelector('[data-id="filename"]'));
  const uploaded = () => blockOf(id)?.querySelector('a[data-action="view"]') != null;
  return widget(
    'file',
    () => (name() === '' ? [] : [name()]),
    async (answer, resume) => {
      // The photo asks for a picture, and opens a window to cut it.
      if (answer.kind !== 'resume' || !resume || id === 'avatar') return 'refused';
      if (name() !== '') return name() === resume.fileName ? 'ok' : 'refused';
      const input = blockOf(id)?.querySelector<HTMLInputElement>('input[type=file]');
      if (!input) return 'refused';
      giveFile(input, resume.fileName, resume.bytes);
      // When an upload fails, an error page takes the form's place.
      const done = () => (!form() || (uploaded() && name() === resume.fileName) ? true : null);
      await until(done, 60_000);
      return uploaded() ? 'ok' : 'refused';
    },
  );
}

/** A list that exists only while it is open. */
const combobox = (id: string) =>
  blockOf(id)?.querySelector<HTMLInputElement>('[data-input-type="select"] input[role=combobox]') ??
  null;
const isOpen = (id: string) =>
  blockOf(id)?.querySelector<HTMLElement>('[data-input-type="select"]')?.dataset.open === 'true';
const listed = (id: string) =>
  [...(blockOf(id)?.querySelectorAll<HTMLElement>('[role=listbox] [role=option]') ?? [])].map(
    (option) => ({ option, label: text(option.querySelector('[data-role="option-label"]')) }),
  );

async function openList(id: string) {
  if (!isOpen(id)) combobox(id)?.click();
  const list = await until(() => (listed(id).length > 0 ? listed(id) : null), 3000);
  if (list)
    known.set(
      id,
      list.map((o) => o.label),
    );
  return list ?? [];
}
async function closeList(id: string): Promise<void> {
  const box = combobox(id);
  if (box && isOpen(id)) key(box, 'Tab', 9); // a second click does not close it
  await until(() => (isOpen(id) ? null : true), 1000);
}

function dropdown(widget: Make, id: string): Widget {
  const value = () => combobox(id)?.value ?? '';
  return widget(
    'choice',
    () => (value() === '' ? [] : [value()]),
    async (answer) => {
      const name = wanted(answer)?.[0];
      if (name === undefined) return 'refused';
      if (matches(value(), name)) return 'ok';
      const wantedOption = (await openList(id)).find((o) => matches(o.label, name));
      if (!wantedOption) {
        await closeList(id);
        return 'no_option';
      }
      wantedOption.option.click();
      const picked = () => (!isOpen(id) && matches(value(), name) ? true : null);
      return (await until(picked, 2000)) ? 'ok' : 'refused';
    },
    { options: known.get(id) ?? [] },
  );
}

const widgets = () =>
  blocks().flatMap((block) => {
    const id = keyOf(block);
    return isList(id) ? rowsOf(block, id) : (widgetOf(block) ?? []);
  });
const widget = (id: string) => widgets().find((w) => w.field.id === id);

const submitted = () => document.querySelector('[data-ui="successful-submit"]') !== null;

function pageKind(): PageKind | null {
  if (submitted()) return 'submitted';
  if (document.querySelector(`${FORM} [data-ui="firstname"]`)) return 'form';
  // A closed job leads to "Page not found", or to the company's list of jobs.
  if (location.pathname === '/oops' || /[?&]not_found=true/.test(location.search))
    return 'job_closed';
  // Too many pages opened, or an upload that failed. Loading the page again helps.
  return /unknown error/i.test(text(document.querySelector('h1'))) ? 'no_form' : null;
}

export const workable: Site = {
  name: 'workable',
  overlaps: true,

  async ready(signal) {
    const page = (await until(pageKind, 60_000, signal)) ?? 'no_form';
    // What the user typed here within the last hour is back too; then the address is theirs.
    const address = blockOf('address')?.querySelector('input')?.value;
    if (page === 'form' && address && !keptByPage('address')) guessed = address;
    return page;
  },

  async openRows({ work, education }) {
    await onPage(async () => {
      await startRows('experience', work);
      await startRows('education', education);
    });
  },

  fields: () => widgets().map((w) => w.field),

  options: (field) =>
    onPage(async () => {
      if (!combobox(field.id)) return widget(field.id)?.field.options ?? [];
      const list = await openList(field.id);
      await closeList(field.id);
      return list.map((o) => o.label);
    }),

  async fill(field, answer, resume) {
    const now = widget(field.id);
    if (!now || now.field.userOnly) return { ok: false, why: 'refused' };
    const set = () => now.set(answer, resume);
    // An upload takes a second, and the rest of the form can be filled meanwhile.
    const turns = now.field.kind === 'file' ? onUploads : onPage;
    const outcome = await (now.field.row ? set() : turns(set)).catch((error: unknown) => {
      if (error instanceof RefusedToPress) return 'refused' as const;
      throw error;
    });
    return outcome === 'ok' ? { ok: true } : { ok: false, why: outcome };
  },

  read: (field) => widget(field.id)?.read() ?? [],

  order(field) {
    if (field.meaning === 'resume') return -1;
    if (!field.row) return 0;
    // A new entry goes on top of its list, so the oldest is added first; and none without its name.
    const name = field.meaning === 'job_title' || field.meaning === 'school';
    return 1000 - field.row.index - (name ? 0.5 : 0);
  },

  next: () => null,
  submit: () => document.querySelector<HTMLElement>(`${FORM} [data-ui="apply-button"]`),
  submitted,
};

/** Whether the page keeps a value for this question in the browser: it does so for an hour. */
function keptByPage(id: string): boolean {
  const code = /\/j\/(\w+)/.exec(location.pathname)?.[1];
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(`evergreen-persistence-${code}`) ?? '{}');
    return typeof kept === 'object' && kept !== null && id in kept;
  } catch {
    return false;
  }
}

export const workableAddress: FormAddress = (job) =>
  `https://apply.workable.com/${encodeURIComponent(job.boardSlug)}/j/${encodeURIComponent(job.externalId)}/apply/`;
