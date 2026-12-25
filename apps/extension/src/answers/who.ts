import { plainWords, type AutofillPlan } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { countryName, countryOfOption, countryOption } from './countries';
import { isChoice, isText, only, partsOf, text, yesNo } from './options';
import { core, isPlace, saysOnly, wordSet, type Ask } from './wording';

/** Who the user is, how to reach them, and where they live. */

const FIRST =
  /^(?:(?:legal )?(?:first|given)(?: legal)? names?|forenames?|vorname|prenom|voornaam|primer nombre)$/;
const LAST =
  /^(?:(?:legal )?(?:last|family)(?: legal)? name|(?:legal )?surname|nachname|familienname|nom de famille|apellidos?|achternaam)$/;
const FULL =
  /^(?:(?:(?:full|legal|complete) )*name|first and last name|first name and last name|vollstandiger name|nom complet|nom et prenom|prenom et nom|nombre completo|nombre y apellidos?|volledige naam|preferred name)$/;
const PREFERRED = /^preferred (?:first )?name$/;

/** Words before a family name that belong to it: "van", "de la". */
const PARTICLES = new Set(
  'van von der den de la del di da dos du el al bin ibn le ter ten'.split(' '),
);
/** First halves of a first name, never one alone. */
const HALF_NAMES = /^(?:abd|abdul|abdel|abdal|abu|umm)$/i;

/**
 * A full name split as most forms mean it: the first word is the first name and the rest the last,
 * so a father's name goes with the family name. Null for a part in doubt: "Abdul" alone, or a name
 * in another script.
 */
function splitName(fullName: string): { first: string | null; last: string | null } {
  const name = fullName.trim().replace(/\s+/g, ' ');
  if (!/^[\p{Script=Latin}\p{M}\s.,'’-]+$/u.test(name)) return { first: null, last: null };
  const comma = name.split(/\s*,\s*/);
  if (comma.length === 2 && comma[0] && comma[1]) return { first: comma[1], last: comma[0] };
  const words = name.split(' ');
  if (words.length === 1) return { first: words[0]!, last: null };
  // "Abdul Karim" is one first name; a particle starts the family name: "Maria de la Cruz".
  const firstLength = HALF_NAMES.test(words[0]!) && !PARTICLES.has(words[1]!) ? 2 : 1;
  if (words.length <= firstLength) return { first: null, last: null };
  return { first: words.slice(0, firstLength).join(' '), last: words.slice(firstLength).join(' ') };
}

/** The rest of the full name when `part` starts it (or ends it), in any case or accent. */
function restOf(full: string, part: string, fromEnd = false): string | null {
  const words = full.split(' ');
  const size = part.split(/\s+/).length;
  if (size >= words.length) return null;
  const said = fromEnd ? words.slice(-size) : words.slice(0, size);
  if (plainWords(said.join(' ')) !== plainWords(part)) return null;
  return (fromEnd ? words.slice(0, -size) : words.slice(size)).join(' ');
}

/**
 * The user's names: a first or last name in the profile comes first, then one they saved as an
 * answer, then the split. Given one, the other is what is left of the full name, or else left.
 */
function names(plan: AutofillPlan) {
  const contact = plan.answers.contact;
  const full = contact?.fullName?.trim().replace(/\s+/g, ' ') ?? null;
  const saved = (label: RegExp) =>
    plan.savedAnswers.find((kept) => label.test(core(plainWords(kept.question))))?.answer.trim() ??
    null;
  const first = contact?.firstName?.trim() || saved(FIRST);
  const last = contact?.lastName?.trim() || (full?.includes(' ') ? saved(LAST) : null);
  if (first || last) {
    const rest = (part: string, fromEnd = false) => (full ? restOf(full, part, fromEnd) : null);
    return {
      full,
      first: first || (last ? rest(last, true) : null),
      last: last || (first ? rest(first) : null),
    };
  }
  return { full, ...(full ? splitName(full) : { first: null, last: null }) };
}

/** Somebody else's details, or a signature. */
const NOT_THE_USER =
  /\b(?:references?|refer(?:r\w+|ees?)|emergency|guardians?|parents?|mothers?|fathers?|maiden|next of kin|spouses?|partners?|dependants?|dependents?|children|family|relatives?|recruiters?|manager|supervisor|signature)\b/;
export const isSomebodyElses = (ask: Ask) => NOT_THE_USER.test(plainWords(ask.field.section ?? ''));
/** A label that asks for something else than the kind of field the company took for it. */
const ANOTHER_PLACE =
  /\b(?:prefer\w*|desired|want|wish|like|interest(?:ed)?|interview|destination|sales|territory|registration|alma mater|grow|grew|did|lived|have|employment|second(?:ary)?|alternat\w+|title|nickname|mov(?:e|ing)|relocat\w+|travel\w*|visit\w*|work\w*|job|role|position|office|contract|appl(?:y|ying|ied)|birth\w*|born|citizenship|nationality|previous\w*|former|past|other|another|employers?|company|client|stud(?:y|ied)|school|university|country code)\b/;
const asksAnother = (question: string) => {
  const key = plainWords(question);
  return NOT_THE_USER.test(key) || (ANOTHER_PLACE.test(key) && !/^preferred\b.*\bname$/.test(key));
};
/** What the site says the field is for, unless the label says otherwise: "Emergency contact phone". */
export const meaningOf = ({ field }: Ask) => (asksAnother(field.question) ? null : field.meaning);
/** A section about where they want to go, where "City" is not their own. */
const WANTED_PLACE =
  /\b(?:desired|prefer\w*|wanted|target|ideal|travel|destination|interview|would you like|want to|relocat\w+|(?:work|job|office|role) location)\b(?!.*\bauthori[sz]ation\b)/;

/** The details of an employer or a school, unless the label says "you". */
const ANOTHERS =
  /\bemployers?\b|\b(?:work|job) history\b|\b(?:work|professional) experience$|\b(?:employment|education|school|university)\b|^(?:(?:current|previous|last|most recent) )?(?:company|organi[sz]ation|business|institution|internship|sponsor|job|position|role)(?: (?:\d+|details|information|address))?$|^(?!(?:section|step|part|page|questions?) )(?:\w+ )+\d+$/;
export const isOfAnEmployer = ({ field, ask }: Ask) => {
  const section = plainWords(field.section ?? '');
  // "Application for employment" is the form itself.
  return ANOTHERS.test(section) && !/\bapplication\b/.test(section) && !/\byour?\b/.test(ask);
};

/** A name asked for in a form about a disability or being a veteran, or under a promise, signs it. */
const SIGNED =
  /\b(?:self identif\w*|disabilit\w+|veterans?|acknowledge?\w*|agree\w*|certif\w+|declar\w+|consents?|statements?|sign(?:ed|ature|atures)?(?! (?:up|in))|arbitration|terms|conditions|polic(?:y|ies)|(?<!\b(?:work|location) )authori[sz]ations?|attest\w*|affirm\w*|background check|cc 305|waivers?|release|disclosures?|notice|privacy|gdpr|data protection)\b|^legal$/;

export const isSigned = ({ field }: Ask) => SIGNED.test(plainWords(field.section ?? ''));

export function name(ask: Ask): Answer | null {
  if (!isText(ask) || isSigned(ask)) return null;
  const label = core(ask.ask);
  const meaning = meaningOf(ask);
  const { full, first, last } = names(ask.plan);
  // The site's own name field, labelled "First Name" by the company.
  if (FIRST.test(label)) return text(first);
  if (LAST.test(label)) return text(last);
  if (meaning === 'first_name') return text(first);
  if (meaning === 'last_name') return text(last);
  if (meaning === 'full_name') return text(full);
  if (meaning === 'preferred_name' || PREFERRED.test(label))
    return ask.field.required ? text(first) : null;
  return FULL.test(label) ? text(full) : null;
}

const EMAIL =
  /^(?:(?:confirm|contact|personal|primary) )?(?:e ?mail(?: ?address| ?adresse| ?adres)?|mail address|adresse (?:e ?mail|electronique)|courriel|correo(?: electronico)?)$/;
const PHONE =
  /^(?:(?:contact|personal|primary|best) )?(?:(?:mobile|cell|phone|telephone|contact)(?: phone)?(?: number| no)?|cellphone|telefon(?:nummer)?|handynummer|mobilnummer|numero de telephone|telefono|numero de telefono|telefoonnummer)$/;

export function contact(ask: Ask): Answer | null {
  if (!isText(ask)) return null;
  const label = core(ask.ask);
  const meaning = meaningOf(ask);
  if (meaning === 'email' || EMAIL.test(label)) return text(ask.plan.email);
  if (meaning === 'phone' || PHONE.test(label)) return text(ask.plan.answers.contact?.phone);
  return null;
}

/** The option with the dialling code of the user's number; a shared code goes by where they live. */
export function phoneCountry(ask: Ask): Answer | null {
  const digits = ask.plan.answers.contact?.phone?.replace(/[^\d+]/g, '') ?? '';
  if (ask.field.meaning !== 'phone_country' || !digits.startsWith('+')) return null;
  const codeOf = (option: string) => option.match(/\+\s?(\d[\d\s-]*)/)?.[1]?.replace(/\D/g, '');
  const codes = ask.options
    .map((option) => codeOf(option) ?? '')
    .filter((code) => code !== '' && digits.startsWith(`+${code}`));
  const longest = Math.max(0, ...codes.map((code) => code.length));
  const same = ask.options.filter((option) => {
    const code = codeOf(option) ?? '';
    return code.length === longest && digits.startsWith(`+${code}`);
  });
  if (longest === 0 || same.length < 2) return only(same, () => true);
  const home = ask.plan.answers.home?.country;
  return home ? only(same, (option) => countryOfOption(option) === home) : null;
}

const LINK_WORDS =
  wordSet(`linkedin github website websites portfolio blog personal profile profiles
  url urls link links page site handle username web account include like any other relevant projects
  work public etc x com behance writing sample number applicable if`);
const LINKS = [
  [/\blinkedin\b/, 'linkedin'],
  [/\bgithub\b/, 'github'],
  [/\b(?:website|portfolio)\b/, 'website'],
] as const;

/** A link to the user: of those the question lists, the first one they have. */
export function link(ask: Ask): Answer | null {
  if (!isText(ask)) return null;
  const contact = ask.plan.answers.contact;
  const meaning = meaningOf(ask);
  if (meaning === 'linkedin' || meaning === 'github' || meaning === 'website')
    return text(contact?.[meaning]);
  const label = core(ask.ask);
  if (/^(?:other|any other)\b/.test(label) || !saysOnly(label, LINK_WORDS)) return null;
  const first = LINKS.flatMap(([word, key]) => {
    const at = label.search(word);
    return at >= 0 && contact?.[key] ? [{ at, key, url: contact[key] }] : [];
  }).sort((a, b) => a.at - b.at)[0];
  if (!first) return null;
  if (!/\b(?:handle|username)\b/.test(label)) return text(first.url);
  return text(
    first.url.match(/\b(?:github\.com|linkedin\.com\/in)\/([^/?#]+)\/?(?:[?#].*)?$/i)?.[1],
  );
}

const ADDRESS =
  /^(?:(?:full|home|physical|mailing|current|postal|residential|complete) )*address(?: street(?: address)? city state(?: and)? (?:zip|postal)(?: code)?)?$/;
const STREET =
  /^(?:street(?: address| name and number)?|address line 1|strasse(?: und hausnummer)?)$/;
const POSTAL =
  /^(?:zip(?: code)?|post ?code|postal code|(?:zip|postal)(?: code)? (?:or )?(?:zip|postal)(?: code)?|plz|postleitzahl|code postal|codigo postal)$/;
const LIVING = '(?:based|located|live|reside|living|residing|residence|current)';
const CITY = new RegExp(
  `^(?:current )?(?:city|town|stadt|wohnort|ville|ciudad)(?: ${LIVING})*(?: ${LIVING})?$`,
);
const REGION = new RegExp(
  `^(?:current )?(?:state|region|province|state (?:or )?(?:province|region|county))(?: ${LIVING})?$`,
);
const COUNTRY = new RegExp(
  `^(?:current )?(?:country|land|pays|pais)(?: ${LIVING})*$|^residence country$`,
);
const LOCATION = new RegExp(
  `^(?:(?:current )?location(?: city(?: (?:and )?country)?)?|where(?: ${LIVING})+|(?:current )?city (?:and )?country(?: ${LIVING})*|wo wohnst|wohnsitz)$`,
);
const CITY_REGION = new RegExp(
  `^(?:(?:where(?: ${LIVING})*|(?:current )?location) )?(?:current )?city (?:and )?state(?: (?:or )?(?:county|province))?(?: country)?(?: ${LIVING})*$`,
);

/** "City, Country", also in parts for a search that lists places. */
function place(ask: Ask, withRegion = false): Answer | null {
  const { city, region, country } = ask.plan.answers.home ?? {};
  if (!city || !country) return null;
  const parts = [city, withRegion ? region : null, countryName(country)].filter(Boolean);
  return {
    kind: 'text',
    text: parts.join(', '),
    place: { city, region: region ?? null, country: countryName(country) },
  };
}

/** The user's place in a list of cities, regions or countries. */
function placeOption(ask: Ask): Answer | null {
  const { city, region, country } = ask.plan.answers.home ?? {};
  if (!country) return null;
  const within = (option: string, name: string | null | undefined) =>
    name ? ` ${plainWords(option)} `.includes(` ${plainWords(name)} `) : false;
  return (
    only(ask.options, (option) => {
      const [first = '', ...rest] = option.split(/\s*[,(]\s*/);
      const others = rest.map((part) => part.replace(/\)$/, ''));
      // "London, ON" is not London, England.
      return (
        plainWords(first) === plainWords(city ?? '-') &&
        others.every(
          (part) =>
            countryOfOption(part) === country || plainWords(part) === plainWords(region ?? '-'),
        )
      );
    }) ??
    only(
      ask.options,
      (option) =>
        within(option, region) &&
        within(option, countryName(country)) &&
        // "Texas - Houston, United States" is not for someone in Austin.
        partsOf(option, /\//).every((part) =>
          [city, region, countryName(country)].some(
            (own) =>
              countryOfOption(part) === country || plainWords(part) === plainWords(own ?? '-'),
          ),
        ),
    ) ??
    countryAnswer(ask, country)
  );
}

function countryAnswer(ask: Ask, code: string): Answer | null {
  if (isText(ask)) return text(countryName(code));
  if (!isChoice(ask)) return null;
  const option = countryOption(ask.options, code);
  return option === null ? null : { kind: 'options', options: [option] };
}

export function home(ask: Ask): Answer | null {
  const home = ask.plan.answers.home;
  if (!home || ask.field.meaning === 'phone_country') return null;
  // Beside a signature "City" is where it was signed.
  if (WANTED_PLACE.test(plainWords(ask.field.section ?? '')) || isSigned(ask)) return null;
  const label = core(ask.ask.replace(/HOMECITY|COUNTRY|EUROPE/g, 'elsewhere'));
  const { kind } = ask.field;
  const meaning = meaningOf(ask);
  const is = (wanted: typeof meaning, wording: RegExp) => wording.test(label) || meaning === wanted;
  // A search box for places is a choice on some sites: without a list, its text is what to type.
  const typed = isText(ask) || (kind === 'choice' && ask.options.length === 0 && meaning !== null);
  if (COUNTRY.test(label) || is('country', COUNTRY))
    return home.country ? countryAnswer(ask, home.country) : null;
  if (!typed) {
    const asked = meaning === 'location' || (LOCATION.test(label) && label !== 'location');
    return kind === 'choice' && (asked || CITY.test(label)) ? placeOption(ask) : null;
  }
  if (is('location', LOCATION)) {
    const regionToo = meaning === null && /\bcity\W+(?:and )?state\b/i.test(ask.whole);
    return place(ask, regionToo);
  }
  if (CITY_REGION.test(label)) return place(ask, true);
  if (is('city', CITY)) {
    const found = place(ask);
    return found?.kind === 'text' && home.city ? { ...found, text: home.city } : text(home.city);
  }
  if (is('region', REGION)) return text(home.region);
  if (is('postal_code', POSTAL)) return text(home.postalCode);
  if (is('street', STREET)) return text(home.street);
  if (!ADDRESS.test(label) || !home.street || !home.city || !home.country) return null;
  const lines = [home.street, home.city, home.region, home.postalCode, countryName(home.country)];
  return text(lines.filter(Boolean).join(', '));
}

const RESIDES =
  /^(?:do|are) you (?:currently |presently )?(?:live|living|reside|residing|based|located)(?: right now)? in (?:the )?(.*)$/;
/** "Do you live in X?" */
export function residence(ask: Ask): Answer | null {
  const where = ask.ask.match(RESIDES)?.[1];
  const { country } = ask.plan.answers.home ?? {};
  if (where === undefined || !country || ask.named.length === 0) return null;
  const inCountry = where.match(/^(.*?) ?COUNTRY(?:(?: or| and)?(?: the)? COUNTRY)*$/);
  // "Athens, Greece", but not "a country other than Greece".
  if (!inCountry || (inCountry[1] !== '' && !isPlace(inCountry[1]!, ask))) return null;
  const here = ask.named.filter((named) => named.code === country);
  if (here.length === 0) return yesNo(ask, false, new Set());
  const sure = here.some((named) => named.whole) && /^(?:HOMECITY)?$/.test(inCountry[1]!);
  // Nobody told us they live in two.
  const inTwo = ask.named.length > 1 && /\band\b/.test(where);
  return sure && !inTwo ? yesNo(ask, true, new Set()) : null;
}

const LIVES_IN =
  /^(?:(?:please )?(?:select|choose|indicate|confirm|enter) )?(?:(?:what|which) is )?(?:your |the )?(?:current )?(?:country (?:of residence|(?:where|in which) you (?:currently )?(?:live|reside|are (?:currently )?(?:based|located))|you (?:currently )?(?:live|reside) in)|(?:which|what) country do you (?:currently )?(?:live|reside) in|in (?:which|what) country do you (?:currently )?(?:live|reside)|residence country)$/;
const OTHER =
  /^(?:others?|other country|another country|(?:country )?not (?:listed|in (?:the|this) list)|(?:my )?country (?:is )?not (?:listed|in (?:the|this) list)|rest of (?:the )?world|none of the above|elsewhere|other please specify)$/;

/** "Which country do you live in?": their country, or the list's one "Other" when it is not there. */
export function residenceCountry(ask: Ask): Answer | null {
  const country = ask.plan.answers.home?.country;
  if (!country || ask.field.kind !== 'choice' || !LIVES_IN.test(ask.ask)) return null;
  const others = ask.options.filter((option) => OTHER.test(plainWords(option)));
  const named = ask.options.filter((option) => !others.includes(option));
  if (named.some((option) => countryOfOption(option) === country))
    return countryAnswer(ask, country);
  // An option that is no country may be a region that holds theirs.
  if (others.length !== 1 || named.some((option) => countryOfOption(option) === null)) return null;
  return { kind: 'options', options: others };
}
