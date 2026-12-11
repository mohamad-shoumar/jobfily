import type { Answer, Field, ResumeFile } from '../form/types';
import { matches } from './match';
import { inTurn, leave, text, turn, type, until } from './react';

/** The boxes of Workable's forms: finding them, and typing and choosing in them. */

export const FORM = 'form[data-ui="application-form"]';
export const form = () => document.querySelector<HTMLElement>(FORM);

export type Outcome = 'ok' | 'no_option' | 'refused';
/** Looks a box up again: it may have been drawn anew. */
export type Find = () => HTMLInputElement | HTMLTextAreaElement | null;

export const onPage = inTurn();

export const blocks = () => [
  ...document.querySelectorAll<HTMLElement>(`${FORM} [data-ui="section-fields"] > *`),
];
const KEYED = '[data-ui]:not([data-ui="option"], [data-ui="calendar-icon"]), [name]';
export function keyOf(block: HTMLElement): string | null {
  const named = block.matches('[data-ui]') ? block : block.querySelector<HTMLElement>(KEYED);
  return named?.dataset.ui ?? named?.getAttribute('name') ?? null;
}
export const blockOf = (key: string) => blocks().find((block) => keyOf(block) === key) ?? null;

export const hasError = (around: Element | null) => around?.querySelector('[id$="_error"]') != null;

// Boxes to type in.

/** Types a text and leaves the box. False when the site drops it or marks it as wrong. */
async function setText(find: Find, value: string): Promise<boolean> {
  const box = find();
  if (!box || box.disabled) return false;
  // The site takes a longer text from a script, and then calls it an error.
  if (box.maxLength >= 0 && value.length > box.maxLength) return false;
  await type(box, value);
  const typed = find();
  if (typed) await leave(typed);
  return true;
}
const sameText = (a: string, b: string) => a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');

export const key = (box: HTMLElement, name: string, keyCode: number) =>
  box.dispatchEvent(new KeyboardEvent('keydown', { key: name, keyCode, bubbles: true }));

/** Writes a date as the box's placeholder shows it: month first or last, in any language's letters. */
export function dateText(placeholder: string, date: string): string | null {
  const [, year, month, day = '01'] = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(date) ?? [];
  if (!year || !month) return null;
  return placeholder.replace(/\p{L}+/gu, (letters) =>
    letters.length === 4 ? year : /^[MΜ]+$/iu.test(letters) ? month : day,
  );
}

export async function setDate(find: Find, date: string): Promise<boolean> {
  const value = dateText(find()?.placeholder ?? '', date);
  if (!value) return false;
  const box = find();
  if (!box || box.disabled) return false;
  // Until it has seen a key, the box throws away what is typed. This one does nothing.
  key(box, 'Unidentified', 0);
  await type(box, value);
  const typed = find();
  if (typed) await leave(typed);
  return find()?.value === value;
}

/**
 * Closes the calendar that opened over the form. An end date is lost with it the first time, and
 * stays when it is typed again: the calendar does not come back then.
 */
export async function closeCalendar(find: Find, date: string): Promise<boolean> {
  const box = find();
  if (!box) return false;
  key(box, 'Tab', 9);
  await turn();
  return find()?.value !== '' || setDate(find, date);
}

export interface Widget {
  field: Field;
  read(): string[];
  set(answer: Answer, resume: ResumeFile | null): Promise<Outcome>;
}
export function wanted(answer: Answer): string[] | null {
  if (answer.kind === 'options') return answer.options;
  if (answer.kind === 'checked') return [answer.checked ? 'yes' : 'no'];
  return answer.kind === 'text' ? [answer.text] : null;
}

export function textSetter(find: Find, kind: 'text' | 'long_text' | 'number' | 'phone') {
  return async (answer: Answer): Promise<Outcome> => {
    if (answer.kind !== 'text') return 'refused';
    let value = answer.text;
    if (kind === 'number') {
      value = value.replace(/[\s,]/g, ''); // anything but digits is dropped without a sign
      if (!/^\d+(?:\.\d+)?$/.test(value)) return 'refused';
    }
    // Without its country, a number is taken for one of the country the visitor seems to be in.
    if (kind === 'phone' && !value.trim().startsWith('+')) return 'refused';
    if (!(await setText(find, value))) return 'refused';
    const now = find()?.value ?? '';
    const digits = now.replace(/\D/g, '');
    const kept =
      kind === 'phone'
        ? digits !== '' && value.replace(/\D/g, '').endsWith(digits.replace(/^0/, ''))
        : kind === 'number'
          ? Number(now.replace(/,/g, '')) === Number(value)
          : sameText(now, value);
    return kept ? 'ok' : 'refused';
  };
}

/** Radios (yes and no, or one of several) and boxes (several). */
interface Choice {
  input: HTMLInputElement;
  label: string;
  on: boolean;
}
export function choicesOf(block: HTMLElement | null): Choice[] {
  return [
    ...(block?.querySelectorAll<HTMLInputElement>('input:is([type=radio], [type=checkbox])') ?? []),
  ].map((input) => ({
    input,
    label: text(
      input.closest('label')?.querySelector('[id^="radio_label_"], [id^="checkbox_label_"]'),
    ),
    on: input.closest('[role=radio], [role=checkbox]')?.getAttribute('aria-checked') === 'true',
  }));
}

export async function setChoices(
  find: () => Choice[],
  answer: Answer,
  one: boolean,
): Promise<Outcome> {
  const names = wanted(answer);
  if (!names) return 'refused';
  const said: Record<string, string> = { true: 'yes', false: 'no' }; // in every language
  const start = find();
  const wants = names.map((name) =>
    start.findIndex(
      (c) => matches(c.label, name) || (one && matches(said[c.input.value] ?? '', name)),
    ),
  );
  if (names.length === 0 || wants.includes(-1) || (one && wants.length > 1)) return 'no_option';
  for (const at of start.keys()) {
    const on = wants.includes(at);
    if (find()[at]?.on === on || (one && !on)) continue;
    find()[at]?.input.click();
    if (!(await until(() => (find()[at]?.on === on ? true : null), 2000))) return 'refused';
  }
  return 'ok';
}
