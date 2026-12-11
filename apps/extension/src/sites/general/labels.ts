import { drawn, textOf } from './visible';

/** The question a field asks, in the page's own words, from whatever the page ties to it. */

export interface Label {
  text: string;
  required: boolean;
}

/** The whole of a label that says what to do with the box, not what it asks for. */
const HINT =
  /^(?:please )?(?:search|select|choose|pick|type|textbox|combobox|enter|auswählen|bitte wählen|sélectionner|seleccionar|seleziona|selecteer|(?:your )?answer)(?: (?:an?|one|or|to|the|your|from|here|below|text|type|search|list|option|options|value|item|answer|file|something))*[\s.…:*]*$|^(?:drop|drag) |^upload(?: a)?(?: file)?$|^total \d+ files?\b|^[-–—.…\s]*$/i;
/** Loose words near a box, or in it: any that start like a hint may be one. */
const SAYS_NOTHING =
  /^(?:search|select|choose|pick|type|textbox|enter|please select|auswählen|bitte wählen|sélectionner|seleccionar|seleziona|selecteer|your answer|answer)\b.{0,25}$|^(?:drop|drag) |^upload(?: a)?(?: file)?$|^total \d+ files?\b|^[-–—.…\s]*$/i;
const REQUIRED_WORDS =
  'required|mandatory|obligatoire|erforderlich|pflichtfeld|obligatorio|requerido|obbligatorio|verplicht|obrigatório|wymagane|obligatorisk|krävs';
const OPTIONAL_WORDS =
  'optional|facultatif|opcional|facoltativo|optioneel|freiwillig|valgfri|valfritt';
const END_MARK = new RegExp(
  `(?:\\s*[*✱:])+$|\\s*\\((?:${REQUIRED_WORDS}|${OPTIONAL_WORDS})\\)$|\\s+(?:Required|Optional)$`,
  'i',
);
const START_MARK = new RegExp(
  `^(?:[*✱]|Required\\.|\\((?:${REQUIRED_WORDS}|${OPTIONAL_WORDS})\\)|\\d{1,2}[.)](?=\\s))\\s*`,
  'i',
);
const SAYS_REQUIRED = new RegExp(`[*✱]|\\((?:${REQUIRED_WORDS})\\)|\\bRequired$`, 'i');

export const saysRequired = (text: string) => SAYS_REQUIRED.test(text);

/** A question without its marks: "Email* (required)" → "Email". */
export function withoutMarks(text: string): string {
  let clean = text.trim();
  for (let before = ''; before !== clean;) {
    before = clean;
    clean = clean.replace(END_MARK, '').replace(START_MARK, '').trim();
  }
  return clean === '' ? text.trim() : clean;
}

const label = (nodes: Node[]): Label | null => {
  const marked = nodes
    .map((node) => `${textOf(node, { marks: true })} ${starAfter(node)}`)
    .join(' ');
  // A title with an explanation under it: the title is the question.
  const text = withoutMarks(nodes.map((node) => titleOf(node)).join(' '));
  return text === '' ? null : { text, required: saysRequired(marked) };
};

/** A star that stands beside the label, not in it. */
function starAfter(node: Node): string {
  const next = node instanceof Element ? node.nextElementSibling : null;
  const text = next ? textOf(next, { marks: true }) : '';
  return /^[*✱]$/.test(text) ? text : '';
}

function titleOf(node: Node): string {
  const whole = textOf(node);
  const titles = ['div, p, a', 'p, a'].map((without) => textOf(node, { without }));
  return titles.find((title) => title !== '' && whole.startsWith(title)) ?? whole;
}

const byIds = (ids: string | null): HTMLElement[] =>
  (ids ?? '')
    .split(/\s+/)
    .map((id) => (id === '' ? null : document.getElementById(id)))
    .filter((element) => element !== null);

/**
 * What the page ties to one box: its labels, the elements its aria-labelledby names, its
 * aria-label. `own` is the box with all its parts: words inside it are its value.
 */
export function tiedLabel(box: Element, own: Element = box): Label | null {
  const labels =
    box instanceof HTMLElement && 'labels' in box ? (box as HTMLInputElement).labels : null;
  const outside = (element: Element) => !own.contains(element);
  const telling = (element: Element) => outside(element) && !HINT.test(textOf(element));
  const named = [...(labels ?? [])];
  const pointed = [box, ...named].map((element) => element.getAttribute('aria-labelledby'));
  const found =
    label(named.filter((element) => drawn(element) && telling(element))) ??
    label(byIds(pointed.join(' ')).filter(telling));
  if (found !== null) return found;
  const said = box.getAttribute('aria-label') ?? '';
  return said === '' || HINT.test(said)
    ? null
    : { text: withoutMarks(said), required: saysRequired(said) };
}

const TITLE = 'label, legend, h1, h2, h3, h4, h5, h6, dt, strong, [class*="label" i]';
const isTitle = (node: Node) => node instanceof Element && node.matches(TITLE);
const BOX =
  'input:not([type="hidden"]), select, textarea, [role="combobox"], [contenteditable="true"]';

/** The nearest words before a box, up to the box before it. */
export function nearbyLabel(box: Element, form: Element): Label | null {
  for (let at: Element | null = box; at && at !== form; at = at.parentElement) {
    const before: Node[] = [];
    let blocked = false;
    for (let node = at.previousSibling; node; node = node.previousSibling) {
      if (node instanceof Element) {
        if (!drawn(node)) continue;
        if (node.matches(BOX) || [...node.querySelectorAll(BOX)].some(drawn)) {
          blocked = true;
          break;
        }
        if (node.matches('button, [role="alert"], a')) continue;
      }
      const hint = isTitle(node) ? HINT : SAYS_NOTHING;
      if (!hint.test(textOf(node))) before.push(node);
    }
    const title = before.find(isTitle);
    const found = title ?? before[0];
    // Words after the star are no longer the question.
    const near = found ? label([found]) : null;
    if (near) return { ...near, text: near.text.split(/ [*✱] /)[0]! };
    if (blocked) return null;
  }
  return null;
}

/** The last resort: what the box shows while empty. */
export function shownWhenEmpty(box: Element): Label | null {
  for (const name of ['placeholder', 'title']) {
    const text = box.getAttribute(name) ?? '';
    if (text !== '' && !SAYS_NOTHING.test(text))
      return { text: withoutMarks(text), required: saysRequired(text) };
  }
  return null;
}

/** The question of a group of choices: its legend, or the group's own label, or the words before. */
export function groupLabel(choices: Element[], form: Element): Label | null {
  const first = choices[0];
  if (!first) return null;
  const holdsOnlyThese = (group: Element) =>
    [...group.querySelectorAll(BOX)].every((box) => choices.includes(box) || !drawn(box));
  for (let at = first.parentElement; at && form.contains(at); at = at.parentElement) {
    if (!choices.every((choice) => at!.contains(choice))) continue;
    if (!holdsOnlyThese(at)) break;
    const legend = at.matches('fieldset') ? at.querySelector(':scope > legend') : null;
    const found =
      (legend && label([legend])) ?? (at.matches('fieldset, [role]') ? tiedLabel(at, first) : null);
    if (found) return found;
  }
  return nearbyLabel(optionBox(first, choices), form);
}

/** The outermost element that holds this choice and none of the others. */
function optionBox(choice: Element, choices: Element[]): Element {
  let box = choice;
  for (let at = choice.parentElement; at; at = at.parentElement) {
    if (choices.some((other) => other !== choice && at!.contains(other))) break;
    box = at;
  }
  return box;
}

/**
 * The heading a field stands under, if it is not a question itself. The only <h1> is the page's
 * title ("Engineering Manager"), and says nothing about the questions.
 */
export function sectionOf(box: Element, form: Element, questions: Set<string>): string | null {
  let section: string | null = null;
  const headings = document.querySelectorAll('h1').length > 1 ? 'h1, h2, h3, h4' : 'h2, h3, h4';
  for (const heading of form.querySelectorAll(`${headings}, legend`)) {
    if (!(heading.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
    const title = withoutMarks(titleOf(heading));
    if (title !== '' && !questions.has(title) && drawn(heading)) section = title;
  }
  return section;
}
