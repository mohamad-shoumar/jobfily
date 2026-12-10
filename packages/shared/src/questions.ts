/**
 * Rules about application-form questions shared by the api and the extension, so a question means the
 * same on both sides.
 */

/**
 * The key two askings of one question share: case, accents, punctuation, spacing and a "required" or
 * "optional" mark do not matter. Empty when the text holds no letter or digit.
 */
export function questionKey(question: string): string {
  return question
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\((?:required|optional)\)|[*✱]/g, ' ')
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()
    .slice(0, 500);
}

/** A company's name without its legal form: "Example Labs, Inc." → "example labs". */
function companyKey(name: string): string {
  return questionKey(name).replace(
    /(?: (?:inc|llc|ltd|limited|gmbh|ag|bv|b v|sa|sas|srl|plc|corp|corporation|co|company|oy|ab|as))+$/,
    '',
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

/**
 * Whether an answer belongs to one company only and must never fill another company's form: the
 * question names the company, "us", "our" or this role, or asks for a cover letter, or the answer
 * names the company.
 */
export function isAboutCompany(question: string, answer: string, company: string): boolean {
  const asked = questionKey(question);
  if (US_THE_COMPANY.test(question) || ABOUT_COMPANY.some((pattern) => pattern.test(asked)))
    return true;
  const name = companyKey(company);
  if (name === '') return false;
  return ` ${asked} `.includes(` ${name} `) || ` ${questionKey(answer)} `.includes(` ${name} `);
}
