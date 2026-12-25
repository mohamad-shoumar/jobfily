import type { Field, Meaning } from '../../form/types';
import { captchaOf } from './captcha';
import {
  type Label,
  groupLabel,
  nearbyLabel,
  saysRequired,
  sectionOf,
  shownWhenEmpty,
  tiedLabel,
  withoutMarks,
} from './labels';
import { fileMeaning, meaningOf } from './meaning';
import { drawn, inSight, textOf } from './visible';

/** The questions of any web form: which boxes belong together, what they ask, and what kind they are. */

export type Widget =
  | {
      type: 'text';
      field: Field;
      box: HTMLInputElement | HTMLTextAreaElement;
      dialCode: Element | null;
    }
  | { type: 'date'; field: Field; box: HTMLInputElement; format: DateFormat }
  | { type: 'select'; field: Field; box: HTMLSelectElement }
  /** Radios (one) or checkboxes (several), and what each says. */
  | { type: 'choices'; field: Field; boxes: HTMLInputElement[] }
  | { type: 'box'; field: Field; box: HTMLInputElement }
  /** A list that opens: an editable box that filters it, or a button. */
  | { type: 'list'; field: Field; trigger: HTMLElement; area: HTMLElement }
  /** `around` also holds what the page shows of a file once it has it. */
  | { type: 'file'; field: Field; box: HTMLInputElement; around: HTMLElement }
  /** Shown and highlighted, never touched. */
  | { type: 'theirs'; field: Field; read: () => string[] };

/** How a date is written: the browser's own boxes, or day, month and year in some order. */
export type DateFormat = 'date' | 'month' | { order: string; between: string };

const CONTROLS = [
  'input',
  'select',
  'textarea',
  '[role="combobox"]',
  'button[aria-haspopup]',
  '[contenteditable="true"]',
].join(', ');
const POPUPS = 'dialog, [role="dialog"], [role="listbox"], [role="menu"]';
const NEVER = new Set(['hidden', 'submit', 'button', 'reset', 'image', 'search', 'range', 'color']);

const YES = /^(?:yes|y|ja|oui|s[ií]|sim|sì|tak)\b/i;
const NO = /^(?:no|n|nein|non|não|nee|nej|nie)\b/i;

/** Only the user can say these: a consent, a signature, a proof of being a person. */
const CONSENT =
  /\bconsent\b|\bprivacy (?:policy|notice|statement)|datenschutz|einwillig|\bsms\b|text messages?\b/i;
const CONSENT_NAME = /consent|gdpr|agreement|marketing|privacy/i;
/** Words that make a single box a consent; in a longer question they can mean anything. */
const AGREES =
  /personal (?:data|information)|données personnelles|datos personales|dati personali|persoonsgegevens|\bI (?:hereby |have read|understand|agree|accept|confirm|certify|acknowledge|authori[sz]e|declare|consent)|\bterms\b|\bagree(?:ment)?\b|ich (?:stimme|akzeptiere|bestätige|willige)|j.accepte|acepto|accetto|akkoord/i;
const SIGNATURE = /\bsignature\b|\bsign (?:here|below)|electronically sign|\bunterschrift\b/i;
/** Beside a name, the date of a signature. */
const SIGNED_ON = /^(?:today.?s date|date signed|signature date)$/i;
/** The start and the end of a job or a school. Alone, "Start date" asks when the user can start. */
const FROM = /^(?:start(?:ing)?(?: (?:date|month|year))?|from(?: date)?)$/i;
const TO = /^(?:end(?:ing)?(?: (?:date|month|year))?|(?:to|until)(?: date)?)$/i;
const RIDDLE =
  /\bhuman (?:check|verification)|captcha|anti-?spam|(?:not |are you )a (?:robot|bot)\b/i;

/** A trap for robots: the site throws away what fills it. */
const STAYS_EMPTY =
  /\b(?:leave|keep) (?:(?:this|it|the|field|box|input|text) ?)*(?:blank|empty)\b(?! (?:if|when|unless))|\bdo not fill (?:in |out )?(?:this|the|it)\b/i;

/** Asked in a few words: "Location", "Where do you live?". A longer question is another one. */
const PLACE =
  /^(?=.{1,45}$).*\b(?:location|city|town|where (?:are|do) you|address|wohnort|ort|ville|ciudad|città)\b/i;
const DIAL_CODE = /^\+\d{1,4}\b|\+\d{1,4}\)?$/;
const DIAL_LABEL = /(?:country|calling|dial|phone)[ _-]?(?:calling[ _-]?|dial[ _-]?)?code/i;

export function widgetsOf(form: Element): Widget[] {
  const boxes = [...form.querySelectorAll<HTMLElement>(CONTROLS)].filter((box) => {
    const popup = box.closest(POPUPS);
    return popup === null || popup.contains(form);
  });
  const done = new Set<Element>();
  const widgets: Widget[] = [];
  for (const box of boxes) {
    if (done.has(box)) continue;
    const widget = widgetOf(box, form, boxes, done);
    if (widget && !STAYS_EMPTY.test(widget.field.question)) widgets.push(widget);
  }
  const captcha = captchaOf(form);
  if (captcha) {
    const said = nearbyLabel(captcha.element, form);
    widgets.push({
      type: 'theirs',
      read: captcha.read,
      field: {
        ...blank(captcha.element, {
          text: said?.text ?? 'The check that you are a person',
          required: true,
        }),
        id: 'captcha',
        userOnly: true,
      },
    });
  }
  return finish(widgets, form);
}

const blank = (element: HTMLElement, label: Label | null): Field => ({
  id: element.id || element.getAttribute('name') || '',
  question: label?.text ?? '',
  kind: 'text',
  required: label?.required ?? false,
  options: [],
  meaning: null,
  row: null,
  section: null,
  userOnly: false,
  element,
});

function widgetOf(
  box: HTMLElement,
  form: Element,
  all: HTMLElement[],
  done: Set<Element>,
): Widget | null {
  if (box instanceof HTMLInputElement) {
    if (NEVER.has(box.type) || box.disabled) return null;
    if (box.type === 'file') return fileWidget(box, form);
    if (box.type === 'radio' || box.type === 'checkbox') return choiceWidget(box, form, all, done);
  }
  if (box instanceof HTMLSelectElement) return selectWidget(box, form);
  if (opensList(box)) return listWidget(box, form, all, done);
  if (!(box instanceof HTMLInputElement || box instanceof HTMLTextAreaElement)) {
    // A rich text editor: its own code must take the keys, so it is the user's.
    if (!box.isContentEditable && box.getAttribute('contenteditable') !== 'true') return null;
    if (!inSight(box)) return null;
    const label = labelOf(box, form);
    return {
      type: 'theirs',
      read: () => list(textOf(box)),
      field: {
        ...blank(box, label),
        kind: 'long_text',
        userOnly: true,
        required: isRequired(box, label),
      },
    };
  }
  return textWidget(box, form, all);
}

const list = (text: string) => (text === '' ? [] : [text]);

const labelOf = (box: HTMLElement, form: Element, own: HTMLElement = box): Label | null =>
  tiedLabel(box, own) ?? nearbyLabel(own, form) ?? shownWhenEmpty(box);

function isRequired(box: Element, label: Label | null): boolean {
  if (label?.required || box.hasAttribute('required')) return true;
  if (box.getAttribute('aria-required') === 'true') return true;
  // "Name*" over a first and a last name.
  const group = box.closest('[role="group"], fieldset, [role="radiogroup"]');
  if (group === null || group.querySelectorAll('input, select, textarea').length > 4) return false;
  if (group.getAttribute('aria-required') === 'true') return true;
  const title = group.matches('fieldset')
    ? group.querySelector(':scope > legend')
    : document.getElementById(group.getAttribute('aria-labelledby') ?? '');
  return title !== null && saysRequired(textOf(title, { marks: true }));
}

function textWidget(
  box: HTMLInputElement | HTMLTextAreaElement,
  form: Element,
  all: HTMLElement[],
): Widget | null {
  if (!inSight(box) || box.disabled || box.readOnly) return null;
  const label = labelOf(box, form);
  const field: Field = {
    ...blank(box, label),
    required: isRequired(box, label),
    meaning: meaningOf(box, label?.text ?? ''),
  };
  if (field.meaning === 'resume') field.meaning = null; // A place to paste it as text.
  if ([RIDDLE, SIGNATURE, SIGNED_ON].some((words) => words.test(field.question)))
    field.userOnly = true;
  if (box instanceof HTMLTextAreaElement)
    return { type: 'text', box, dialCode: null, field: { ...field, kind: 'long_text' } };
  if (box.type === 'password')
    return { type: 'theirs', read: () => list(box.value), field: { ...field, userOnly: true } };
  const format = dateFormat(box, field.question);
  if (format) return { type: 'date', box, format, field: { ...field, kind: 'date' } };
  if (box.type === 'number') field.kind = 'number';
  const phone = box.type === 'tel' || field.meaning === 'phone';
  return { type: 'text', box, dialCode: phone ? dialCodeBeside(box, all) : null, field };
}

/** The country code's own box in front of a phone number, if there is one. */
function dialCodeBeside(box: Element, all: HTMLElement[]): Element | null {
  const before = all[all.indexOf(box as HTMLElement) - 1];
  return before && isDialCode(before) ? before : null;
}

export const shownDialCode = (box: Element): string =>
  (box instanceof HTMLInputElement || box instanceof HTMLSelectElement
    ? box instanceof HTMLSelectElement
      ? (box.selectedOptions[0]?.text ?? '')
      : box.value
    : textOf(box)
  ).trim();

function isDialCode(box: Element): boolean {
  if (
    DIAL_LABEL.test(
      `${box.getAttribute('aria-label') ?? ''} ${box.id} ${box.getAttribute('name') ?? ''}`,
    )
  )
    return true;
  return (
    !(box instanceof HTMLTextAreaElement) &&
    box.matches('select, [role="combobox"], button') &&
    DIAL_CODE.test(shownDialCode(box))
  );
}

function dateFormat(box: HTMLInputElement, question: string): DateFormat | null {
  if (box.type === 'date' || box.type === 'month') return box.type;
  if (box.type !== 'text') return null;
  for (const text of [box.placeholder, question]) {
    const found =
      /\b(dd?|mm?|jj|tt|yyyy|aaaa|jjjj)([./ -])(dd?|mm?|tt|jj)(?:\2(yyyy|aaaa|jjjj))?\b/i.exec(
        text,
      );
    if (!found) continue;
    const order = [found[1], found[3], found[4]]
      .map((part) => (!part ? '' : /^m/i.test(part) ? 'm' : part.length === 4 ? 'y' : 'd'))
      .join('');
    if (order.length === 3 && new Set(order).size === 3) return { order, between: found[2] ?? '/' };
  }
  return null;
}

function selectWidget(box: HTMLSelectElement, form: Element): Widget | null {
  const dressed = box.nextElementSibling?.matches(
    '.select2, .chosen-container, .selectize-control',
  );
  if (box.disabled || !(dressed ? drawn(box.nextElementSibling!) : inSight(box))) return null;
  if (isDialCode(box)) return null;
  const label = labelOf(box, form);
  const options = realOptions(box).map((option) => textOfOption(option));
  return {
    type: 'select',
    box,
    field: {
      ...blank(dressed ? (box.nextElementSibling as HTMLElement) : box, label),
      id: box.id || box.name,
      kind: box.multiple ? 'multi_choice' : kindOf(options),
      options,
      required: isRequired(box, label),
      meaning: meaningOf(box, label?.text ?? ''),
      userOnly: RIDDLE.test(label?.text ?? ''),
    },
  };
}

export const textOfOption = (option: HTMLOptionElement) => option.text.replace(/\s+/g, ' ').trim();

/** What a list shows while nothing is chosen; not a style rule such as "placeholder:text-grey". */
export const EMPTY_HINT =
  ':is([id*="placeholder" i], [class*="placeholder" i]):not(input, [class*="placeholder:" i])';

const PLACEHOLDER =
  /^(?:[-–—.\s]*)(?:$|(?:no answer|not selected|please (?:select|choose)|select|choose|pick|bitte (?:aus)?w[äa]hlen|ausw[äa]hlen|s[ée]lectionne|choisi|selecc?ion|elige|selezion|scegli|selecteer|kies|välj|wybierz)\b(?! not\b).{0,40}$)/i;

/** The options that are answers: not the first "Select..." line. */
export const realOptions = (box: HTMLSelectElement): HTMLOptionElement[] =>
  [...box.options].filter(
    (option, at) =>
      !option.disabled &&
      !(at === 0 && !box.multiple && (option.value === '' || PLACEHOLDER.test(option.text))),
  );

export const isPlaceholder = (text: string) => PLACEHOLDER.test(text);

function kindOf(options: string[]): 'yes_no' | 'choice' {
  const [a = '', b = ''] = options;
  const plain = /^\S+$/;
  return options.length === 2 &&
    plain.test(a) &&
    plain.test(b) &&
    ((YES.test(a) && NO.test(b)) || (NO.test(a) && YES.test(b)))
    ? 'yes_no'
    : 'choice';
}

/** Whether a person sees the choice, though its own box may be see-through under a drawn one. */
const choiceShown = (box: HTMLInputElement) =>
  [
    ...[...(box.labels ?? []), box],
    ...[box.closest('[role="radio"], [role="checkbox"]'), box.parentElement],
  ].some((element) => element !== null && inSight(element));

/** What a choice says. */
export function choiceText(box: HTMLInputElement): string {
  const shell = box.closest('[role="radio"], [role="checkbox"]');
  const tied =
    [...(box.labels ?? [])].map((label) => textOf(label)).find((text) => text !== '') ??
    (shell ? tiedLabel(shell, box)?.text : undefined) ??
    tiedLabel(box)?.text;
  if (tied) return tied;
  const next = box.nextSibling ?? box.parentElement?.nextSibling;
  return (next && textOf(next)) || (box.value === 'on' ? '' : box.value);
}

function choiceWidget(
  box: HTMLInputElement,
  form: Element,
  all: HTMLElement[],
  done: Set<Element>,
): Widget | null {
  const alike = all.filter(
    (other): other is HTMLInputElement =>
      other instanceof HTMLInputElement && other.type === box.type,
  );
  let boxes = box.name === '' ? [box] : alike.filter((other) => other.name === box.name);
  if (box.type === 'checkbox' && boxes.length === 1) boxes = checkboxesTogether(box, form, alike);
  for (const one of boxes) done.add(one);
  const shown = boxes.filter((one) => !one.disabled && choiceShown(one));
  const first = shown[0];
  if (!first) return null;
  const options = shown.map(choiceText);
  const single = box.type === 'checkbox' && shown.length === 1;
  const label = single
    ? { text: withoutMarks(options[0] ?? ''), required: saysRequired(labelMarks(first)) }
    : groupLabel(shown, form);
  const question = label?.text || nearbyLabel(first, form)?.text || '';
  const asks = `${question} ${single ? '' : options.join(' ')}`;
  const field: Field = {
    ...blank(single ? boxArea(first) : commonArea(shown), { text: question, required: false }),
    id: (single ? first.id || first.name : first.name || first.id) || '',
    kind: single ? 'yes_no' : box.type === 'checkbox' ? 'multi_choice' : kindOf(options),
    options: single ? [] : options,
    required: shown.some((one) => isRequired(one, label)),
    meaning: meaningOf(first, question),
    userOnly:
      CONSENT.test(asks) ||
      CONSENT_NAME.test(`${first.name} ${first.id}`) ||
      RIDDLE.test(question) ||
      (single && AGREES.test(question)),
  };
  return single ? { type: 'box', box: first, field } : { type: 'choices', boxes: shown, field };
}

const labelMarks = (box: HTMLInputElement) =>
  [...(box.labels ?? [])].map((label) => textOf(label, { marks: true })).join(' ');
const boxArea = (box: HTMLInputElement): HTMLElement => box.labels?.[0] ?? box.parentElement ?? box;

/** Checkboxes with a name each that stand under one question: the answers to it. */
function checkboxesTogether(
  box: HTMLInputElement,
  form: Element,
  checkboxes: HTMLInputElement[],
): HTMLInputElement[] {
  for (let at = box.parentElement; at && at !== form; at = at.parentElement) {
    const inside = checkboxes.filter((other) => at!.contains(other));
    if (inside.length < 2) continue;
    const others = [...at.querySelectorAll('input:not([type="hidden"]), select, textarea')].some(
      (other) => !inside.includes(other as HTMLInputElement) && drawn(other),
    );
    const agreements = inside
      .map(choiceText)
      .some((text) => CONSENT.test(text) || AGREES.test(text));
    return !others && !agreements && groupLabel(inside, form) !== null ? inside : [box];
  }
  return [box];
}

function commonArea(boxes: HTMLElement[]): HTMLElement {
  let area = boxes[0]!.parentElement!;
  while (!boxes.every((box) => area.contains(box)) && area.parentElement) area = area.parentElement;
  // With its question, unless the fieldset is a whole section.
  const group = area.closest('fieldset');
  const all = group?.querySelectorAll('input:not([type="hidden"]), select, textarea') ?? [];
  return group && [...all].every((box) => boxes.includes(box as HTMLElement) || !drawn(box))
    ? group
    : area;
}

function opensList(box: HTMLElement): boolean {
  if (box instanceof HTMLInputElement)
    return (
      box.getAttribute('role') === 'combobox' ||
      /list|both/.test(box.getAttribute('aria-autocomplete') ?? '') ||
      /listbox|menu|true/.test(box.getAttribute('aria-haspopup') ?? '')
    );
  if (box.getAttribute('role') === 'combobox') return !(box instanceof HTMLSelectElement);
  // Many buttons open a menu: only one that says it must be answered, or has a question, is a field.
  return (
    box instanceof HTMLButtonElement &&
    /listbox|menu|true/.test(box.getAttribute('aria-haspopup') ?? '') &&
    box.hasAttribute('aria-required')
  );
}

function listWidget(
  box: HTMLElement,
  form: Element,
  all: HTMLElement[],
  done: Set<Element>,
): Widget | null {
  const usable =
    (box instanceof HTMLInputElement || box instanceof HTMLButtonElement ? !box.disabled : true) &&
    box.getAttribute('aria-disabled') !== 'true' &&
    drawn(box) &&
    box.closest('[aria-hidden="true"]') === null;
  if (!usable || isDialCode(box)) return null;
  // One whole widget around the box: everything up to the next question.
  const others = all.filter((other) => other !== box && !box.contains(other) && drawn(other));
  const names = (box.getAttribute('aria-labelledby') ?? '')
    .split(/\s+/)
    .map((id) => document.getElementById(id))
    .filter((name) => name !== null && !box.contains(name));
  let area: HTMLElement = box;
  for (let at = box.parentElement; at && at !== form; at = at.parentElement) {
    if (others.some((other) => at!.contains(other)) || at.querySelector('label, legend')) break;
    if (names.some((name) => at!.contains(name))) break;
    if (at.matches('[role="group"], fieldset')) break;
    area = at;
  }
  // Radios behind the list are the same question.
  for (const twin of box.closest('fieldset')?.querySelectorAll('input[type="radio"]') ?? [])
    if (!drawn(twin)) done.add(twin);
  const label =
    tiedLabel(box, area) ??
    groupLabel([box], form) ??
    nearbyLabel(area, form) ??
    shownWhenEmpty(box);
  const question = label?.text ?? '';
  if (question === '' && !isRequired(box, label)) return null;
  if (!inSight(box) && !inSight(area)) return null;
  const typed = box instanceof HTMLInputElement && !box.readOnly && box.inputMode !== 'none';
  const meaning: Meaning | null = meaningOf(box, question);
  // A list that says "Select..." has its own options, whatever they are about.
  const hint = area.querySelector(EMPTY_HINT);
  const closed = hint !== null && isPlaceholder(textOf(hint));
  const place =
    typed && !closed && (PLACE.test(question) || meaning === 'location' || meaning === 'city');
  const isResume = /\b(?:resume|résumé|cv)\b/i.test(question) && !typed;
  const upload = isResume ? fileBoxOfMenu(form) : null;
  if (upload)
    return {
      type: 'file',
      box: upload,
      around: attachmentArea(box, form, others),
      field: {
        ...blank(box, label),
        element: area,
        kind: 'file',
        required: isRequired(box, label),
        meaning: 'resume',
      },
    };
  return {
    type: 'list',
    trigger: box,
    area,
    field: {
      ...blank(box, label),
      element: area,
      kind: isResume ? 'file' : place ? 'text' : 'choice',
      required: isRequired(box, label),
      meaning: isResume ? null : meaning,
      userOnly: isResume || RIDDLE.test(question),
    },
  };
}

/** The file box in the menu behind an "Add resume" button, which some sites keep outside the form. */
function fileBoxOfMenu(form: Element): HTMLInputElement | null {
  const forResume = [...document.querySelectorAll<HTMLInputElement>('input[type="file"]')].filter(
    (box) => {
      const menu = form.contains(box) ? null : box.closest(POPUPS);
      return menu !== null && /\b(?:resume|résumé|cv)\b/i.test(menu.textContent ?? '');
    },
  );
  return forResume.length === 1 ? forResume[0]! : null;
}

/** Around the button, up to the next question: where the page shows the file's name. */
function attachmentArea(button: HTMLElement, form: Element, others: HTMLElement[]): HTMLElement {
  let area = button;
  for (let at = button.parentElement; at && at !== form; at = at.parentElement) {
    if (others.some((other) => at!.contains(other))) break;
    area = at;
  }
  return area;
}

function fileWidget(box: HTMLInputElement, form: Element): Widget | null {
  // The box itself is mostly hidden under a drawn button or drop area.
  if (box.closest('[aria-hidden="true"]') !== null) return null;
  let area: HTMLElement = box;
  let around: HTMLElement = box;
  for (let at = box.parentElement; at && at !== form; at = at.parentElement) {
    const others = [...at.querySelectorAll('input:not([type="hidden"]), select, textarea')];
    if (others.some((other) => other !== box && (drawn(other) || other.matches('[type="file"]'))))
      break;
    around = at;
    if (!drawn(area) || textOf(area) === '') area = at;
  }
  if (!drawn(area) || (area === box && !drawn(box))) return null;
  const label = groupedFileLabel(box, form) ?? tiedLabel(box) ?? nearbyLabel(box, form);
  const question = label?.text ?? '';
  return {
    type: 'file',
    box,
    around,
    field: {
      ...blank(box, label),
      element: area,
      kind: 'file',
      required: isRequired(box, label),
      meaning: fileMeaning(box, question),
    },
  };
}

/** "CV* (required)" over an "Add file" button. */
function groupedFileLabel(box: Element, form: Element): Label | null {
  const group = box.closest('[role="group"][aria-labelledby]');
  return group && form.contains(group) && group.querySelectorAll('input[type="file"]').length === 1
    ? tiedLabel(group, box)
    : null;
}

/** Gives each field an id of its own, its section, and the CV its box when only one can be it. */
function finish(widgets: Widget[], form: Element): Widget[] {
  const questions = new Set(widgets.map((widget) => widget.field.question));
  const ids = new Map<string, number>();
  for (const { field } of widgets) {
    const id =
      field.id || field.question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-') || field.kind;
    const times = ids.get(id) ?? 0;
    ids.set(id, times + 1);
    field.id = times === 0 ? id : `${id}~${times + 1}`;
    field.section = sectionOf(field.element, form, questions);
  }
  widgets.forEach(({ field }, at) => {
    const next = widgets.slice(at + 1, at + 4); // month and year may have a box each
    if (FROM.test(field.question) && next.some((other) => TO.test(other.field.question)))
      field.userOnly = true;
  });
  const files = widgets.filter((widget) => widget.type === 'file');
  const resumes = files.filter((widget) => widget.field.meaning === 'resume');
  for (const extra of resumes.slice(1)) extra.field.meaning = null;
  return widgets;
}
