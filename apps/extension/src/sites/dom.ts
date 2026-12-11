/** What the site adapters share: reading labels, setting values with the events a page expects, and waiting. */

/** A macrotask. Unlike a timer it is not slowed in a background tab. */
export const nextTask = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(null);
  });

/**
 * Looks now, and again on each change of the page and each finished request, until `look` gives
 * something. Null after `ms`, or when `signal` aborts.
 */
export function until<T>(
  look: () => T | null | undefined | false | '',
  ms: number,
  signal?: AbortSignal,
): Promise<T | null> {
  return new Promise((resolve) => {
    const end = (found: T | null) => {
      page.disconnect();
      requests.disconnect();
      clearTimeout(timer);
      signal?.removeEventListener('abort', give);
      resolve(found);
    };
    const give = () => end(null);
    const again = () => {
      const found = look();
      if (found) end(found);
    };
    const page = new MutationObserver(again);
    const requests = new PerformanceObserver(again);
    const timer = setTimeout(give, Math.min(ms, 2 ** 31 - 1));
    const found = look();
    if (found) return end(found);
    if (signal?.aborted) return give();
    signal?.addEventListener('abort', give);
    page.observe(document, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    requests.observe({ type: 'resource' });
  });
}

export const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Text without case, accents and punctuation, to compare two spellings of one name. */
export const plain = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim();

/** An element's text without the parts that match `leaveOut` (a required mark, a link, an icon). */
export function textWithout(element: Element | null | undefined, leaveOut: string): string {
  if (!element) return '';
  const copy = element.cloneNode(true) as Element;
  for (const part of copy.querySelectorAll(leaveOut)) part.remove();
  return clean(copy.textContent);
}

const emit = (element: Element, type: string) =>
  element.dispatchEvent(new Event(type, { bubbles: true }));
export const emitInput = (element: Element) =>
  element.dispatchEvent(new InputEvent('input', { bubbles: true }));
export const emitChange = (element: Element) => emit(element, 'change');

/** Sets a value past the setter a page may have put on the element itself. Sends no event. */
export function setValue(
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
  value: string,
): void {
  const prototype = Object.getPrototypeOf(element) as object;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(element, value);
}

/** Whether a one-line field's own limit lets this text through: a script is not stopped by it. */
export const fits = (element: HTMLInputElement | HTMLTextAreaElement, text: string) =>
  element.maxLength < 0 || text.length <= element.maxLength;

export function attach(input: HTMLInputElement, resume: { fileName: string; bytes: Uint8Array }) {
  const files = new DataTransfer();
  files.items.add(
    new File([new Uint8Array(resume.bytes)], resume.fileName, { type: 'application/pdf' }),
  );
  input.files = files.files;
  emitChange(input);
}

/** Writes YYYY-MM-DD the way the field's own words ask ("DD/MM/YYYY"), else as it is. */
export function writeDate(date: string, hint: string): string {
  const [year = '', month = '', day = ''] = date.split('-');
  const asked = /\b(?:dd|mm|yyyy)([/.-])(?:dd|mm)\1(?:dd|yyyy)\b/i.exec(hint);
  if (!asked) return date;
  return asked[0].toLowerCase().replace('yyyy', year).replace('mm', month).replace('dd', day);
}

const YES = new Set(['yes', 'ja', 'oui', 'si', 'sim', 'tak']);
const NO = new Set(['no', 'nein', 'non', 'nee', 'nao', 'nie', 'nej']);

/** A question whose only options are yes and no, in the languages seen on job sites. */
export function isYesNo(options: string[]): boolean {
  if (options.length !== 2) return false;
  const [a, b] = options.map(plain) as [string, string];
  return (YES.has(a) && NO.has(b)) || (NO.has(a) && YES.has(b));
}

const RIDDLE = [
  /\b(?:verify|confirm|prove|check|ensure|sure)\b.{0,30}\b(?:you are|youre|you re)\b.{0,15}\bhuman\b/,
  /\b(?:are you|not) (?:an? )?(?:human|ro?bot|bot)\b/,
];
/** The signs matter here, so it is read before they are dropped. */
const HUMAN_OR_AI = /\bhumans?\s*(?:>|vs\.?|or)\s*(?:ai|robots?|bots?)\b/i;

const CONSENT = [
  /\b(?:privacy|data protection|gdpr|ccpa|consumer privacy act|arbitration|arbitrate)\b/,
  /\bi (?:hereby |do )?(?:agree|consent|certify|authorize|acknowledge|confirm|declare|give my consent|opt in)\b/,
  /\b(?:do you|you) (?:hereby )?(?:consent|acknowledge)\b/,
  /\bby (?:submitting|checking|clicking|selecting|applying|providing|agreeing)\b/,
  /\bprocessing of (?:your )?personal data\b/,
  /^acknowledge\b/,
  /\b(?:digital|electronic|legal) signature\b/,
];

/** A text field that stands for a signature. */
const SIGNED_TEXT =
  /\b(?:digital|electronic|legal) signature\b|\bi hereby\b|^i agree\b|\bby typing your (?:full )?name\b/;

/**
 * Whether a question is the user's alone: a riddle that tells people from programs, or an agreement
 * (a choice with one option, or one whose words ask to agree, consent, acknowledge or sign).
 */
export function isForUserOnly(question: string, isChoice: boolean, options: string[]): boolean {
  const asked = plain(question);
  if (HUMAN_OR_AI.test(question) || RIDDLE.some((riddle) => riddle.test(asked))) return true;
  if (!isChoice) return SIGNED_TEXT.test(asked);
  return options.length === 1 || CONSENT.some((words) => words.test(asked));
}
