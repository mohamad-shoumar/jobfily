import type { Meaning } from '../../form/types';

/** What the markup says a box is: its autocomplete attribute, else its name or id. */

const AUTOCOMPLETE: Record<string, Meaning> = {
  'given-name': 'first_name',
  'family-name': 'last_name',
  name: 'full_name',
  nickname: 'preferred_name',
  email: 'email',
  tel: 'phone',
  'tel-national': 'phone',
  'tel-country-code': 'phone_country',
  'country-name': 'country',
  country: 'country',
  'address-level2': 'city',
  'address-level1': 'region',
  'postal-code': 'postal_code',
  'street-address': 'street',
  'address-line1': 'street',
  organization: 'current_company',
  sex: 'gender',
};

const NAMES: [Meaning, string][] = [
  ['first_name', 'first name|firstname|fname|given name|forename|vorname|prenom'],
  ['last_name', 'last name|lastname|lname|surname|family name|nachname'],
  ['full_name', 'name|full name|fullname'],
  ['preferred_name', 'preferred name|preferred first name|nickname'],
  ['email', 'email|e mail|email address|mail'],
  ['phone', 'phone|phone number|telephone|tel|mobile|mobile number|mobile phone|cell phone'],
  ['location', 'location|current location'],
  ['country', 'country'],
  ['city', 'city|town'],
  ['region', 'state|region|province|county'],
  ['postal_code', 'postal|postal code|zip|zip code|zipcode|postcode'],
  ['street', 'address|street|street address|address line 1|address 1'],
  [
    'linkedin',
    'linkedin|linked in|linkedin url|linkedin link|linkedin profile|linkedin profile url',
  ],
  ['github', 'github|github url|github link|github profile'],
  ['website', 'website|website url|personal website|portfolio|portfolio url'],
  ['resume', 'resume|cv|resume file|cv file|resume upload|resume url|curriculum vitae|lebenslauf'],
  ['cover_letter', 'cover letter|coverletter|cover letter file|motivation letter|anschreiben'],
  ['current_company', 'current company|current employer|organization'],
  ['pronouns', 'pronouns'],
  ['gender', 'gender'],
  ['ethnicity', 'race|ethnicity'],
  ['hispanic_or_latino', 'hispanic or latino|hispanic latino|hispanic ethnicity'],
  ['veteran', 'veteran|veteran status'],
  ['disability', 'disability|disability status'],
];
const BY_NAME = new Map(
  NAMES.flatMap(([meaning, names]) => names.split('|').map((name) => [name, meaning] as const)),
);

/** Words a form builder puts around every name. */
const NOISE =
  /^(?:\d+|r\d*[a-z]?|c|candidate|candidates|applicant|applicants|application|applications|form|forms|field|fields|input|value|attributes|data|radix|id|txt|resumator|user|contact|person|personal|profile|documents?|doc|remote|eeoc?)$/;

function words(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== '');
}

/** The meaning a name spells out, when nothing else is in it: "candidate[first_name]". */
export function meaningOfName(name: string): Meaning | null {
  const all = words(name);
  const known = BY_NAME.get(all.join(' '));
  return known ?? BY_NAME.get(all.filter((word) => !NOISE.test(word)).join(' ')) ?? null;
}

/** Questions about somebody else, or a reason: the box may be named "email" or "contact_name". */
const ASKS_ELSE =
  /^(?:who|whom|whose|why)\b|\b(?:vouch|referees?|references?|referr(?:ed|er|al)|recommended|emergency|notify|next of kin|spouse|guardian|(?:manager|supervisor|parent|partner|colleague)(?:['’]?s)?)\b/i;

/** What the markup says the box is, unless its question clearly asks for something else. */
export function meaningOf(box: Element, question: string): Meaning | null {
  if (ASKS_ELSE.test(question)) return null;
  const token = box.getAttribute('autocomplete')?.trim().toLowerCase().split(/\s+/).at(-1) ?? '';
  const said = Object.hasOwn(AUTOCOMPLETE, token) ? AUTOCOMPLETE[token] : undefined;
  if (said) return said;
  for (const attribute of ['name', 'id', 'data-testid', 'data-qa', 'data-name']) {
    const meaning = meaningOfName(box.getAttribute(attribute) ?? '');
    if (meaning) return meaning;
  }
  return null;
}

const RESUME =
  /\b(?:resume|résumé|cv|curriculum|vitae|lebenslauf|currículum|hoja de vida|życiorys)\b/i;
const COVER = /cover|motivation|anschreiben|lettre|carta|brief\b|personligt/i;
const NOT_THE_CV = /\b(?:not|except|other than|besides|without)\b/i;
/** A box that reads a CV to fill the form is not where the CV is handed in. */
const READS_IT = /autofill|auto-fill|import|parse|fill (?:in|out)/i;

/** Which file a file box is for, from its question first: markup names are often a builder's. */
export function fileMeaning(box: Element, question: string): Meaning | null {
  const named = meaningOf(box, question);
  if (COVER.test(question) || named === 'cover_letter') return 'cover_letter';
  if (READS_IT.test(question)) return null;
  if (RESUME.test(question) && NOT_THE_CV.test(question.split(RESUME)[0]!)) return null;
  return RESUME.test(question) || named === 'resume' ? 'resume' : null;
}
