import { press } from '../form/safety';
import type { Answer, Field, Meaning } from '../form/types';
import { matches } from './match';
import { text, turn, until } from './react';
import {
  blockOf,
  choicesOf,
  hasError,
  onPage,
  setDate,
  textSetter,
  wanted,
  type Find,
  type Outcome,
  type Widget,
} from './workable-page';

/**
 * The lists of jobs and schools. Their questions show in an editor, for one entry at a time; "Update"
 * puts the entry on the page. So the answers to one entry are gathered, and entered together.
 */

export type ListName = 'experience' | 'education';
interface Part {
  name: string;
  question: string;
  kind: Field['kind'];
  required: boolean;
}
interface Rows {
  /** What the editor asks, once seen. */
  parts: Part[];
  count: number;
  /** The row number of each entry on the page, from the top. */
  shown: number[];
}
const LISTS = { experience: 'work', education: 'education' } as const;
const PART_MEANINGS: Record<string, Meaning> = {
  title: 'job_title',
  company: 'job_company',
  summary: 'job_description',
  school: 'school',
  degree: 'degree',
  field_of_study: 'field_of_study',
  start_date: 'start_date',
  end_date: 'end_date',
  current: 'is_current',
};
const rows: Record<ListName, Rows> = {
  experience: { parts: [], count: 0, shown: [] },
  education: { parts: [], count: 0, shown: [] },
};
export const isList = (key: string | null): key is ListName =>
  key === 'experience' || key === 'education';

const inList = <E extends HTMLElement>(list: ListName, ui: string) => [
  ...(blockOf(list)?.querySelectorAll<E>(`[data-ui="${ui}"]`) ?? []),
];
const editor = (list: ListName) => inList(list, 'editor')[0] ?? null;
const partBox = (list: ListName, name: string): HTMLInputElement | HTMLTextAreaElement | null =>
  editor(list)?.querySelector(`[name="${name}"]`) ?? null;

async function openEditor(list: ListName, button: HTMLElement | undefined): Promise<boolean> {
  if (!button || editor(list)) return false; // open already: the user is writing there
  press(button);
  return (await until(() => editor(list), 2000)) !== null;
}
/** "Update" or "Cancel". The editor stays open when the site does not accept the entry. */
async function closeEditor(list: ListName, how: 'save-section' | 'cancel-section') {
  const button = inList(list, how)[0];
  if (button) press(button);
  const closed = () => (editor(list) ? (hasError(editor(list)) ? false : null) : true);
  const done = (await until(closed, 2000)) === true;
  await turn(); // what is typed in the form before the page is done with the editor is lost
  return done;
}

function partsAsked(list: ListName): Part[] {
  const boxes = editor(list)?.querySelectorAll<HTMLInputElement>('[name]') ?? [];
  return [...boxes].map((box) => {
    const block = box.closest('[data-ui="editor"] > *')!;
    const strong = block.querySelector('[id$="_label"] strong');
    const tick = box.type === 'checkbox';
    return {
      name: box.name,
      question: text(tick ? block.querySelector('[id^="checkbox_label_"]') : strong),
      kind: tick
        ? 'yes_no'
        : block.querySelector('[data-ui="calendar-icon"]')
          ? 'date'
          : box.matches('textarea')
            ? 'long_text'
            : 'text',
      required: !tick && text(block).startsWith('*'),
    };
  });
}

export async function startRows(list: ListName, count: number): Promise<void> {
  const block = blockOf(list);
  if (!block) return;
  const here = rows[list];
  const required = !block.querySelector('[id$="_label"] small'); // "(Optional)"
  here.count = Math.max(count, required ? 1 : 0);
  if (here.count > 0 && here.parts.length === 0) {
    if (!(await openEditor(list, inList(list, 'add-section')[0]))) return;
    here.parts = partsAsked(list);
    await closeEditor(list, 'cancel-section');
  }
  // Entries are there already when the form was open before: the site keeps them for an hour. A new
  // one goes on top, so those are the last rows.
  const shown = inList(list, 'group').length;
  if (here.shown.length !== shown)
    here.shown = Array.from({ length: shown }, (_, i) => Math.max(here.count - shown, 0) + i);
}

interface Given {
  name: string;
  answer: Answer;
  done: (outcome: Outcome) => void;
}
/** The answers not entered yet, by row number. */
const waiting: Record<ListName, Map<number, Given[]>> = {
  experience: new Map(),
  education: new Map(),
};

/** Adds an answer to its entry; the entry is saved once all answers given with it are there. */
function setPart(list: ListName, index: number, name: string, answer: Answer): Promise<Outcome> {
  return new Promise((done) => {
    const entries = waiting[list];
    const others = entries.get(index);
    if (others) return void others.push({ name, answer, done });
    entries.set(index, [{ name, answer, done }]);
    void onPage(async () => {
      // A new entry goes on top of its list, so the oldest of those waiting is added first.
      const oldest = Math.max(...entries.keys());
      const given = entries.get(oldest)!;
      entries.delete(oldest);
      const outcomes = await saveEntry(
        list,
        oldest,
        given.map((g) => [g.name, g.answer]),
      ).catch(() => given.map((): Outcome => 'refused'));
      given.forEach((g, i) => g.done(outcomes[i]!));
    });
  });
}

async function saveEntry(
  list: ListName,
  index: number,
  given: [string, Answer][],
): Promise<Outcome[]> {
  const none = given.map((): Outcome => 'refused');
  const { shown } = rows[list];
  const at = shown.indexOf(index);
  const button = at < 0 ? inList(list, 'add-section')[0] : inList(list, 'edit-section')[at];
  if (!(await openEditor(list, button))) return none;

  const outcomes = new Map<string, Outcome>();
  const enter = async () => {
    // "I work here now" last: it shuts the end date.
    const last = ([name]: [string, Answer]) => (name === 'current' ? 1 : 0);
    for (const [name, answer] of [...given].sort((a, b) => last(a) - last(b)))
      if (outcomes.get(name) !== 'ok' || !holds(list, name, answer))
        outcomes.set(name, await setInEditor(list, name, answer));
  };
  await enter();
  // A value typed on a page that was not touched before, or while the CV is being sent, can vanish:
  // look, and type it again.
  for (let i = 0; i < 3; i++) {
    await turn();
    if (given.every(([name, answer]) => outcomes.get(name) === 'ok' && holds(list, name, answer)))
      break;
    await enter();
  }
  if (!(await closeEditor(list, 'save-section'))) {
    await closeEditor(list, 'cancel-section'); // an open editor would keep the user from submitting
    return none;
  }
  if (at < 0) shown.unshift(index);
  return given.map(([name]) => outcomes.get(name)!);
}

const isYes = (answer: Answer) => matches('yes', wanted(answer)?.[0]);

/** Whether the editor still shows an answer that was typed there. */
function holds(list: ListName, name: string, answer: Answer): boolean {
  const box = partBox(list, name);
  if (box instanceof HTMLInputElement && box.type === 'checkbox')
    return choicesOf(editor(list)).some((c) => c.input.name === name && c.on === isYes(answer));
  return box !== null && box.value !== '';
}

async function setInEditor(list: ListName, name: string, answer: Answer): Promise<Outcome> {
  const find: Find = () => partBox(list, name);
  const box = find();
  if (!box) return 'refused';
  if (name === 'current') {
    if (!holds(list, name, answer)) box.click();
    await turn();
    return holds(list, name, answer) ? 'ok' : 'refused';
  }
  if (answer.kind === 'date') return (await setDate(find, answer.date)) ? 'ok' : 'refused';
  return textSetter(find, 'text')(answer);
}

/** "March 2022 - Present", "March 2022", "Until March 2022", in the page's language. */
function period(entry: HTMLElement) {
  const words = text(entry.querySelector('[data-ui="period"] span'));
  const [from, to] = words.split(/\s+[-–]\s+/);
  const year = /\d{4}/;
  if (to !== undefined)
    return { start: from, end: year.test(to) ? to : undefined, now: !year.test(to) };
  return words.split(' ').length > 2 ? { end: words } : { start: words || undefined };
}

function readPart(list: ListName, index: number, name: string): string[] {
  const at = rows[list].shown.indexOf(index);
  const entry = at < 0 ? undefined : inList(list, 'group')[at];
  if (!entry) return [];
  const { start, end, now } = period(entry);
  const value =
    name === 'start_date'
      ? start
      : name === 'end_date'
        ? end
        : name === 'current'
          ? now
            ? 'Yes'
            : end && 'No'
          : entry.querySelector(`[data-ui="${name}"]`)?.textContent?.trim();
  return value ? [value] : [];
}

export function rowsOf(block: HTMLElement, list: ListName): Widget[] {
  const { count, parts, shown } = rows[list];
  const section = text(block.querySelector('[id$="_label"]')?.firstChild as Element | null) || null;
  return Array.from({ length: count }, (_, index) => index).flatMap((index) => {
    const now = readPart(list, index, 'current')[0] === 'Yes';
    const element = inList(list, 'group')[shown.indexOf(index)] ?? block;
    return parts
      .filter((part) => !(now && part.name === 'end_date'))
      .map((part) => ({
        field: {
          id: `${list}#${index}.${part.name}`,
          question: part.question,
          kind: part.kind,
          required: part.required,
          options: part.kind === 'yes_no' ? ['Yes', 'No'] : [],
          meaning: PART_MEANINGS[part.name] ?? null,
          row: { list: LISTS[list], index },
          section,
          userOnly: false,
          element,
        },
        read: () => readPart(list, index, part.name),
        set: (answer: Answer) => setPart(list, index, part.name, answer),
      }));
  });
}
