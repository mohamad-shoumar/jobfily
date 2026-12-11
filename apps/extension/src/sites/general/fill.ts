import type { Answer, FillResult, ResumeFile } from '../../form/types';
import { sameNumber } from '../../form/read-back';
import { press } from '../../form/safety';
import { quiet, turn, until } from '../../form/wait';
import { pickOption, pickPlaceFrom, readList } from './list';
import { fire, setValue } from './set';
import { whichIs } from './text';
import { drawn, textOf } from './visible';
import {
  type DateFormat,
  type Widget,
  choiceText,
  realOptions,
  shownDialCode,
  textOfOption,
} from './widgets';

/** Sets a widget's value, and reads what it holds. */

const OK: FillResult = { ok: true };
const REFUSED: FillResult = { ok: false, why: 'refused' };
const NO_OPTION: FillResult = { ok: false, why: 'no_option' };

export async function fillWidget(
  widget: Widget,
  answer: Answer,
  resume: ResumeFile | null,
): Promise<FillResult> {
  switch (widget.type) {
    case 'text':
      return answer.kind === 'text' ? fillText(widget, answer.text) : REFUSED;
    case 'date':
      return answer.kind === 'date'
        ? put(widget.box, written(answer.date, widget.format))
        : REFUSED;
    case 'select':
      return answer.kind === 'options' ? select(widget.box, answer.options) : REFUSED;
    case 'choices':
      return answer.kind === 'options' ? tick(widget.boxes, answer.options) : REFUSED;
    case 'box':
      return answer.kind === 'checked' ? check(widget.box, answer.checked) : REFUSED;
    case 'list':
      if (answer.kind === 'text') return pickPlaceFrom(widget, answer.text, answer.place);
      return answer.kind === 'options' && answer.options.length === 1
        ? pickOption(widget, answer.options[0]!)
        : REFUSED;
    case 'file':
      return answer.kind === 'resume' && resume !== null ? upload(widget, resume) : REFUSED;
    case 'theirs':
      return REFUSED;
  }
}

/** A phone box that holds nothing but the country's code is empty. */
const ONLY_DIAL_CODE = /^\+?\d{1,4}$|^\+\d[\d ]{0,4}$/;

/** Selects that show their first option from the start: nobody has chosen it. */
const chosen = new WeakSet<HTMLSelectElement>();

export function readWidget(widget: Widget): string[] {
  switch (widget.type) {
    case 'text':
    case 'date': {
      const value = widget.box.value.trim();
      const empty =
        value === '' ||
        (widget.type === 'text' && widget.box.type === 'tel' && ONLY_DIAL_CODE.test(value));
      return empty ? [] : [value];
    }
    case 'select': {
      const real = new Set(realOptions(widget.box));
      const first = widget.box.options[0];
      const byItself = (option: HTMLOptionElement) =>
        !widget.box.multiple &&
        option === first &&
        !option.defaultSelected &&
        !chosen.has(widget.box);
      return [...widget.box.selectedOptions]
        .filter((option) => real.has(option) && !byItself(option))
        .map(textOfOption);
    }
    case 'choices':
      return widget.boxes.filter((box) => box.checked).map(choiceText);
    case 'box':
      return widget.box.checked ? [widget.field.question] : [];
    case 'list':
      return readList(widget);
    case 'file':
      return [...(widget.box.files ?? [])].map((file) => file.name);
    case 'theirs':
      return widget.read();
  }
}

/** From then on the select's first option is a choice: the user's or ours. */
export function noteChosen(event: Event): void {
  if (event.target instanceof HTMLSelectElement) chosen.add(event.target);
}

async function fillText(
  { box, field, dialCode }: Extract<Widget, { type: 'text' }>,
  text: string,
): Promise<FillResult> {
  // Never a cut answer: one that is too long is the user's to shorten.
  if (box.maxLength > 0 && text.length > box.maxLength) return REFUSED;
  if (dialCode === null) {
    const result = await put(box, text);
    if (field.meaning !== 'phone' || !result.ok || sameNumber(text, box.value)) return result;
    await put(box, ''); // Cut by the box's own format: a number that does not work.
    return REFUSED;
  }
  const code = /\+(\d{1,4})/.exec(shownDialCode(dialCode))?.[1];
  const digits = text.replace(/\D/g, '');
  if (code === undefined || !text.trim().startsWith('+')) return put(box, text);
  // The code has a box of its own, with another country's: choosing it is left for the user.
  if (!digits.startsWith(code)) return REFUSED;
  return put(
    box,
    field.meaning === 'phone' || box.type === 'tel' ? digits.slice(code.length) : text,
  );
}

async function put(
  box: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): Promise<FillResult> {
  const before = box.value;
  setValue(box, value);
  if (box.value === '' && value !== '') return REFUSED; // "ten" in a number box
  fire(box, 'input');
  await turn();
  fire(box, 'change');
  fire(box, 'focusout');
  await turn();
  return box.value !== '' && (box.value !== before || before === value) ? OK : REFUSED;
}

function written(date: string, format: DateFormat): string {
  if (format === 'date') return date;
  if (format === 'month') return date.slice(0, 7);
  const parts: Record<string, string> = {
    y: date.slice(0, 4),
    m: date.slice(5, 7),
    d: date.slice(8, 10),
  };
  return [...format.order].map((part) => parts[part]).join(format.between);
}

async function select(box: HTMLSelectElement, wanted: string[]): Promise<FillResult> {
  const options = realOptions(box);
  const picked = wanted.map((text) => options[whichIs(options.map(textOfOption), text) ?? -1]);
  if (picked.length === 0 || picked.some((option) => option === undefined)) return NO_OPTION;
  if (box.multiple) for (const option of options) option.selected = picked.includes(option);
  else box.selectedIndex = picked[0]!.index;
  chosen.add(box);
  fire(box, 'input');
  fire(box, 'change');
  await turn();
  return picked.every((option) => option!.selected) ? OK : REFUSED;
}

async function tick(boxes: HTMLInputElement[], wanted: string[]): Promise<FillResult> {
  const picked = wanted.map((text) => boxes[whichIs(boxes.map(choiceText), text) ?? -1]);
  if (picked.length === 0 || picked.some((box) => box === undefined)) return NO_OPTION;
  for (const box of boxes) {
    const want = picked.includes(box);
    // A radio cannot be unticked, and ticking one takes the others away.
    if (box.checked === want || (box.type === 'radio' && !want)) continue;
    await click(box);
  }
  return boxes.every((box) => box.checked === picked.includes(box)) ? OK : REFUSED;
}

async function check(box: HTMLInputElement, want: boolean): Promise<FillResult> {
  if (box.checked !== want) await click(box);
  return box.checked === want ? OK : REFUSED;
}

/** Ticks a radio or a checkbox; some pages listen only on the drawn one around it. */
async function click(box: HTMLInputElement): Promise<void> {
  const want = !box.checked;
  box.click();
  await turn();
  if (box.checked === want) return;
  const shell = box.closest('[role="radio"], [role="checkbox"]');
  // Some pages draw it as a button, and one without a type submits.
  if (shell instanceof HTMLButtonElement) press(shell);
  else if (shell) fire(shell, 'click');
  await until(() => (box.checked === want ? true : null), 1000);
}

const FAILED =
  /\b(?:failed|error|invalid|too (?:large|big)|not (?:supported|allowed)|could not|couldn.t|try again)\b/i;
const BUSY =
  '[role="progressbar"]:not([aria-valuenow="100"]), progress, [aria-busy="true"], [class*="spinner" i], [class*="uploading" i], [class*="loading" i]';
const BUSY_WORDS = /\b(?:uploading|processing|analy[sz]ing|parsing|loading)\b/i;
const READS_CV = /\b(?:parsed?|autofill|auto-fill|pre-?fill|fill (?:in|out))\b/i;

/** Whether the form says beside a file box that it fills its boxes from the CV. */
export const readsCv = (widget: Widget) =>
  widget.type === 'file' && READS_CV.test(textOf(widget.around));

/** Boxes the page has locked; some forms lock them all while they read the CV. */
const locked = () =>
  document.querySelectorAll(':is(input, select, textarea):disabled, [aria-disabled="true"]').length;

async function upload(
  { box, around: area }: Extract<Widget, { type: 'file' }>,
  resume: ResumeFile,
): Promise<FillResult> {
  const before = textOf(area);
  const lockedBefore = locked();
  const turning = () => [...area.querySelectorAll(BUSY)].filter(drawn).length;
  const turningBefore = turning();
  const files = new DataTransfer();
  // A copy: the bytes may come from a buffer the browser does not take as it is.
  files.items.add(
    new File([new Uint8Array(resume.bytes)], resume.fileName, { type: 'application/pdf' }),
  );
  box.files = files.files;
  fire(box, 'input');
  fire(box, 'change');
  await turn();
  const stem = stemOf(resume.fileName);
  const words = () => (area.isConnected ? textOf(area) : '');
  const failed = () => FAILED.test(words()) && !FAILED.test(before);
  const held = () => words().includes(stem) || (box.isConnected && box.files!.length > 0);
  const taken = await until(() => (held() ? true : failed() ? false : null), 8000);
  const busy = () =>
    turning() > turningBefore || (BUSY_WORDS.test(words()) && !BUSY_WORDS.test(before));
  await until(() => (busy() ? null : true), 40_000);
  if (READS_CV.test(before)) {
    await quiet(600, 3000);
    await until(() => (locked() <= lockedBefore ? true : null), 20_000);
    await quiet(300, 2000);
  }
  return taken && !failed() ? OK : REFUSED;
}

/** Enough of a file's name to know it by, when a page cuts long ones. */
export const stemOf = (fileName: string) => fileName.replace(/\.[^.]*$/, '').slice(0, 12);
