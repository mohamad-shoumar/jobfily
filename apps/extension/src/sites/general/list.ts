import type { Answer, FillResult } from '../../form/types';
import { press } from '../../form/safety';
import { until } from '../../form/wait';
import { pickCity } from '../city';
import { whichIs } from './text';
import { fire, setValue } from './set';
import { drawn, textOf } from './visible';
import { type Widget, EMPTY_HINT, isPlaceholder } from './widgets';

/** Lists that open: react-select, Radix, MUI, Headless UI, plain ARIA menus. */

type Place = Extract<Answer, { kind: 'text' }>['place'];
type List = Extract<Widget, { type: 'list' }>;

const LISTS = '[role="listbox"], [role="menu"], [role="tree"], [role="grid"]';
const OPTIONS =
  '[role="option"], [role="menuitemradio"], [role="menuitemcheckbox"], [role="menuitem"], [role="treeitem"], [id*="-option-"]';
const OPEN_MS = 2500;
/** A place or school list asks its server after a pause in typing. */
const SEARCH_MS = 6000;

/** What the list shows as chosen. */
export function readList({ trigger, area }: List): string[] {
  const typed = trigger instanceof HTMLInputElement ? trigger.value.trim() : '';
  if (typed !== '') return chosenText(typed);
  const ids = (name: string) =>
    (trigger.getAttribute(name) ?? '').split(/\s+/).filter((id) => id !== '');
  const named = [...ids('aria-labelledby'), ...ids('aria-describedby')];
  const inside = named
    .map((id) => document.getElementById(id))
    .filter((part) => part !== null && trigger.contains(part));
  // A button named by its question and by a part of itself: that part is the value.
  if (inside.length > 0)
    return chosenText(
      inside
        .map((part) => textOf(part!))
        .join(' ')
        .trim(),
    );
  const without = [EMPTY_HINT, 'label, legend', ...named.map((id) => `#${CSS.escape(id)}`)].join(
    ', ',
  );
  const button = trigger instanceof HTMLInputElement ? '' : textOf(trigger, { without });
  return chosenText(button || textOf(area, { without }));
}

const chosenText = (text: string) => (text === '' || isPlaceholder(text) ? [] : [text]);

export async function listOptions(widget: List): Promise<string[]> {
  const open = await openList(widget);
  const texts = open === null ? [] : optionsIn(open).map((option) => textOf(option));
  await closeList(widget);
  return texts;
}

/** Opens the list and clicks the option that says `text`, looking it up by typing if need be. */
export async function pickOption(widget: List, text: string): Promise<FillResult> {
  const find = () => {
    const options = drawnOptions(widget);
    const at = whichIs(
      options.map((option) => textOf(option)),
      text,
    );
    return at === null ? null : options[at]!;
  };
  await openList(widget);
  let option = find();
  if (option === null && canType(widget.trigger)) {
    type(widget.trigger, text);
    option = await until(find, SEARCH_MS);
  }
  return choose(widget, option);
}

/** Types a place and clicks the suggestion that is that place. */
export async function pickPlaceFrom(widget: List, text: string, place: Place): Promise<FillResult> {
  if (!canType(widget.trigger)) return pickOption(widget, text);
  await openList(widget, 300);
  const before = new Set(drawnOptions(widget));
  type(widget.trigger, text);
  const pick = () => {
    const fresh = drawnOptions(widget).filter((option) => !before.has(option));
    const texts = fresh.map((option) => textOf(option));
    const at = place ? texts.indexOf(pickCity(texts, place) ?? '') : whichIs(texts, text);
    return at === null ? null : (fresh[at] ?? null);
  };
  return choose(widget, await until(pick, SEARCH_MS));
}

const canType = (trigger: HTMLElement): trigger is HTMLInputElement =>
  trigger instanceof HTMLInputElement && !trigger.readOnly && trigger.inputMode !== 'none';

function type(box: HTMLInputElement, text: string): void {
  setValue(box, text);
  fire(box, 'input');
}

async function choose(widget: List, option: HTMLElement | null): Promise<FillResult> {
  if (option === null) {
    if (canType(widget.trigger) && widget.trigger.value !== '') type(widget.trigger, '');
    await closeList(widget);
    return { ok: false, why: 'no_option' };
  }
  clickLikeAPerson(option);
  const shown = await until(() => (readList(widget).length > 0 ? true : null), OPEN_MS);
  if (openedList(widget) !== null) await closeList(widget);
  return shown ? { ok: true } : { ok: false, why: 'refused' };
}

/** Lists drawn before we opened ours: a page may have others. */
const othersOf = new WeakMap<HTMLElement, Set<Element>>();

async function openList(widget: List, ms = OPEN_MS): Promise<HTMLElement | null> {
  const already = openedList(widget);
  if (already) return already;
  othersOf.set(widget.trigger, new Set([...document.querySelectorAll(LISTS)].filter(drawn)));
  clickLikeAPerson(widget.trigger);
  return until(() => {
    const list = openedList(widget);
    return list !== null && optionsIn(list).length > 0 ? list : null;
  }, ms);
}

/** The list this trigger opened, if it is open. */
function openedList({ trigger, area }: List): HTMLElement | null {
  const ids = `${trigger.getAttribute('aria-controls') ?? ''} ${trigger.getAttribute('aria-owns') ?? ''}`;
  for (const id of ids.split(/\s+/)) {
    const list = id === '' ? null : document.getElementById(id);
    if (list && drawn(list)) return list;
  }
  const inside = [...area.querySelectorAll<HTMLElement>(LISTS)].find(drawn);
  if (inside) return inside;
  // Older react-select marks its options only by their ids.
  const unmarked = [...area.querySelectorAll<HTMLElement>('[id*="-option-"]')].find(drawn);
  if (unmarked?.parentElement) return unmarked.parentElement;
  const others = othersOf.get(trigger);
  if (!others) return null;
  return (
    [...document.querySelectorAll<HTMLElement>(LISTS)].find(
      (list) => drawn(list) && !others.has(list),
    ) ?? null
  );
}

function optionsIn(list: HTMLElement): HTMLElement[] {
  const marked = [...list.querySelectorAll<HTMLElement>(OPTIONS)];
  const all = marked.length > 0 ? marked : [...list.querySelectorAll<HTMLElement>('li')];
  return all.filter(
    (option) =>
      option.getAttribute('aria-disabled') !== 'true' && drawn(option) && textOf(option) !== '',
  );
}

function drawnOptions(widget: List): HTMLElement[] {
  const list = openedList(widget);
  return list === null ? [] : optionsIn(list);
}

async function closeList(widget: List): Promise<void> {
  if (openedList(widget) === null) return;
  // Leaving the box and a click beside it: what a person would do. The page may have focused it. Not
  // a click on the page's body: a form in a pop-up may close on that.
  if (document.activeElement === widget.trigger) widget.trigger.blur();
  else for (const name of ['blur', 'focusout']) fire(widget.trigger, name);
  for (const name of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
    fire(widget.area.parentElement ?? document.body, name);
  // More than the second a hidden tab may take: a click on a list that is closing opens it again.
  if (await closes(widget, 1100)) return;
  clickLikeAPerson(widget.trigger);
  await closes(widget, 1000);
}

const closes = async (widget: List, ms: number) =>
  (await until(() => (openedList(widget) === null ? true : null), ms)) ?? false;

/**
 * The events of a mouse click, in their order. The click on a button goes through press(), and
 * there is none on a button that submits its form or a link that leads away.
 */
function clickLikeAPerson(element: HTMLElement): void {
  for (const name of ['pointerover', 'mouseover', 'pointermove', 'mousemove']) fire(element, name);
  for (const name of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) fire(element, name);
  const button = element.closest<HTMLElement>('button, a[href]:not([href^="#"])');
  if (button === null) fire(element, 'click');
  else if (button instanceof HTMLButtonElement && button.type !== 'submit') press(button);
}
