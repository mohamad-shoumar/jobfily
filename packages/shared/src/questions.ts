/**
 * Rules about application-form questions shared by the api and the extension, so a question means the
 * same on both sides.
 */

// Control characters (except tab and line breaks), and what shows as nothing: zero-width spaces and
// joiners, soft hyphens, direction marks, tag characters.
const INVISIBLE =
  // eslint-disable-next-line no-control-regex
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|\p{Default_Ignorable_Code_Point}/gu;

/** The text as a person sees it: a word with a hidden character in it is that word. */
export const withoutInvisible = (text: string) => text.replace(INVISIBLE, '');

/** Lower case, with one space for each run of `other`, and no "required" or "optional" mark. */
const spaced = (text: string, other: RegExp) =>
  text
    .toLowerCase()
    .replace(/\((?:required|optional)\)|[*✱]/g, ' ')
    .replace(/['’]/g, '')
    .replace(other, ' ')
    .trim();

/**
 * Only the words of a text, to look for words in it: no case, accents, punctuation or currency. Two
 * different questions can have the same words: what is the same question is for questionKey to say.
 */
export const plainWords = (text: string): string =>
  spaced(withoutInvisible(text).normalize('NFKD').replace(/\p{M}/gu, ''), /[^\p{L}\p{N}+#]+/gu);

/** The longest key (a CHECK in the database). */
const MAX_KEY = 500;

/** 53 bits of a text as 11 characters (cyrb53): enough to tell questions apart, not to keep secrets. */
function digest(text: string): string {
  let a = 0xdeadbeef;
  let b = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const unit = text.charCodeAt(i);
    a = Math.imul(a ^ unit, 2654435761);
    b = Math.imul(b ^ unit, 1597334677);
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36).padStart(11, '0');
}

/**
 * The key two askings of one question share: case, punctuation, spacing, invisible characters, a
 * "required" or "optional" mark and the accents on Latin letters do not matter. What changes the
 * question stays: a currency, "<", ">", "%", and the marks of other scripts, which make other words.
 * A question too long for a key ends in a digest of all of it. Empty when the text holds no letter
 * or digit.
 *
 * Saved answers are stored under it (docs/data-model.md): changing it loses the ones it moves.
 */
export function questionKey(question: string): string {
  const key = spaced(
    withoutInvisible(question)
      .normalize('NFKD')
      .replace(/(?<=[\p{Script=Latin}\p{N}]\p{M}*)\p{M}+/gu, '')
      .replace(/[\p{Sc}<>≤≥%]/gu, ' $& '),
    /[^\p{L}\p{M}\p{N}\p{Sc}<>≤≥%+#]+/gu,
  );
  if (!/[\p{L}\p{N}]/u.test(key)) return '';
  return key.length <= MAX_KEY ? key : `${key.slice(0, MAX_KEY - 12)} ${digest(key)}`;
}

const LEGAL_FORM =
  /(?: (?:inc|llc|ltd|limited|gmbh|ag|bv|b v|nv|n v|sa|sas|srl|plc|corp|corporation|co|company|oy|ab|as))+$/;

/** A company's name without its legal form: "Example Labs, Inc." → "example labs". */
const withoutLegalForm = (name: string) => plainWords(name).replace(LEGAL_FORM, '');

/** Words a brand often carries in its full name: "Monzo Bank" is "Monzo" too. */
const GENERIC =
  / (?:bank|banking|labs?|technolog(?:y|ies)|tech|software|group|holdings?|systems?|solutions|ai|hq|apps?|digital|global|international|services|studios?|health|games|financial|finance|capital|ventures|io|robotics|data|cloud|security|energy|media|networks?|payments?)$/;

const escaped = (words: string) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Whether a text names the company: its whole name, spaced or not, or its brand with a capital. */
function namesCompany(text: string, company: string): boolean {
  // "ElevenLabs" is also written "Eleven Labs".
  const key = withoutLegalForm(company.replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2'));
  if (key === '') return false;
  // "Monzo's" is Monzo.
  const said = withoutInvisible(text).replace(/(?<=[\p{L}\d])['’]s(?![\p{L}\d])/gu, '');
  const whole = key.split(' ').map(escaped).join(' ?');
  if (new RegExp(`(?:^| )${whole}(?: |$)`).test(plainWords(said))) return true;
  // Only a word of its own: "ElevenLabs" is no "Eleven".
  const full = withoutLegalForm(company);
  let brand = full;
  while (GENERIC.test(brand)) brand = brand.replace(GENERIC, '');
  if (brand === full || brand.length < 3) return false;
  const found = said.normalize('NFKD').replace(/\p{M}/gu, '');
  const pattern = brand.split(' ').map(escaped).join('\\s?');
  return [...found.matchAll(new RegExp(`(?<![\\p{L}\\d])${pattern}(?![\\p{L}\\d])`, 'giu'))].some(
    ([name]) => /^\p{Lu}/u.test(name),
  );
}

const ABOUT_COMPANY = [
  /\bour\b/,
  /\bthis (?:role|position|job|company|team|opportunity|vacancy|opening)\b/,
  /\bthe (?:role|position)\b/,
  /\b(?:cover|motivation) letter\b/,
  /\bwhy (?:do|are|would) you (?:want|like|interested|applying|joining)\b/,
];
/** "us" the company, not "US" the country: read before the case is dropped. */
const US_THE_COMPANY = /\b[Uu]s\b/;
/** "HOW DID YOU HEAR ABOUT US?" ends with the company, in any case. */
const ABOUT_US = /\babout us\b(?=\s*(?:[?.!,;:)]|$|(?:and|or)\b))/i;

/**
 * Whether an answer belongs to one company only and must never fill another company's form: the
 * question names the company, "us", "our" or this role, or asks for a cover letter, or the answer
 * names the company.
 */
export function isAboutCompany(question: string, answer: string, company: string): boolean {
  const asked = plainWords(question);
  if (
    US_THE_COMPANY.test(withoutInvisible(question)) ||
    ABOUT_US.test(withoutInvisible(question)) ||
    ABOUT_COMPANY.some((pattern) => pattern.test(asked))
  )
    return true;
  return namesCompany(question, company) || namesCompany(answer, company);
}
