import { press } from '../form/safety';
import type { Answer, Field, ResumeFile } from '../form/types';
import { AshbyCalls, type Outcome } from './ashby-calls';
import { inTurn, leave, text, turn, type, until } from './react';
import { isUserOnly } from './user-only';

/** What every question on an Ashby form shares: saving a change, and the lists that open over it. */

export const C = 'ashby-application-form';
export const QUESTION = '[data-field-path]';

/** How setting one field once ended. limited: worth another try. */
export type Result = Outcome | 'no_option' | 'refused';

export interface Widget {
  field: Field;
  read(): string[];
  /** `again`: the page shows this answer but Ashby did not get it, so the page must send it once more. */
  set(answer: Answer, resume: ResumeFile | null, again: boolean): Promise<Result>;
}

export const onLists = inTurn(); // one list open at a time

let calls: AshbyCalls | null = null;
export const watch = () => (calls ??= new AshbyCalls());

/** `box`: the text box this change types into. */
export async function save(make: () => Promise<void> | void, box?: HTMLElement): Promise<Outcome> {
  const change = await watch().change(make);
  if (!change) return 'silent';
  return box ? watch().typed(change, () => leave(box)) : watch().outcome(change);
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
export async function closeList(input: HTMLInputElement): Promise<void> {
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await leave(input);
  await until(() => (popup() ? null : true), 1000);
}

/** Clicks the option `find` returns, and waits for the list to go. */
export async function pick(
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
export function search(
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

export async function openDropdown(input: HTMLInputElement): Promise<HTMLElement[]> {
  const opener = input.nextElementSibling;
  if (!popup() && opener instanceof HTMLElement) press(opener);
  return (await until(loadedOptions, 3000)) ?? [];
}

export type Parts = Pick<Field, 'id' | 'question' | 'required' | 'section' | 'element'>;

export function field(parts: Parts, kind: Field['kind'], more: Partial<Field> = {}): Field {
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
export function wanted(answer: Answer): string[] | null {
  if (answer.kind === 'options') return answer.options;
  return answer.kind === 'text' ? [answer.text] : null;
}
