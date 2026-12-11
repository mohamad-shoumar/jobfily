import { questionKey, type AutofillPlan } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { countryName, countryOfNationality, countryOfOption, inEU, nearEU } from './countries';
import { isChoice, isDecline, isText, lead, only, text, yesNo } from './options';
import { core, plain, saysOnly, withoutExamples, wordSet, type Ask } from './wording';

/** May the user work there, do they need a visa, and which passports they hold. */

interface Permission {
  authorized: boolean | null;
  sponsor: boolean | null;
  citizen: boolean | null;
}

/** A citizen may work at home, and an EU citizen in the whole EU; an answer about it comes first. */
function permissionIn(country: string, { answers }: AutofillPlan): Permission {
  const row = answers.workCountries?.find((given) => given.country === country);
  const passports = answers.citizenships ?? [];
  const citizen = passports.length === 0 ? null : passports.includes(country);
  const free = citizen || (inEU(country) && passports.some(inEU));
  const authorized = row?.authorized ?? (free ? true : null);
  return {
    authorized,
    sponsor: row?.needsSponsorship ?? (free && authorized ? false : null),
    citizen,
  };
}

/** What is true in all of them; null where they differ. */
function inAll(countries: string[], plan: AutofillPlan): Permission | null {
  const each = countries.map((country) => permissionIn(country, plan));
  const same = (key: keyof Permission) =>
    each.every((one) => one[key] === each[0]![key]) ? each[0]![key] : null;
  if (each.length === 0) return null;
  return { authorized: same('authorized'), sponsor: same('sponsor'), citizen: same('citizen') };
}

const AT_HOME =
  /\bcountry (?:where |in which |that )?you (?:are )?(?:currently )?(?:live|reside|located|based|residing|living)\b|\b(?:your|you) current (?:country|location)\b|\bwhere you (?:are )?(?:currently )?(?:live|reside|located|based)\b/;

/** The countries a question is about: those it names, where the user lives, or the job's. */
function scope(ask: Ask): string[] {
  const { plan } = ask;
  if (ask.named.length > 0) return ask.named.map((named) => named.code);
  if (AT_HOME.test(ask.ask)) return plan.answers.home?.country ? [plan.answers.home.country] : [];
  if (/\byou (?:currently )?work\b/.test(ask.ask)) return [];
  const elsewhere = ask.around.some((named) => !plan.job.countries.includes(named.code));
  if (elsewhere) return [];
  // "The EU" stands for the job's countries there; a passport of one opens them all.
  return ask.ask.includes('EUROPE') && !plan.job.countries.every(inEU) ? [] : plan.job.countries;
}

const WORDS = wordSet(`COUNTRY EUROPE HOMECITY now currently current present presently future either
  authorized authorised authorization authorisation legal legally lawful lawfully right rights eligible
  eligibility entitled allowed permitted permission permit work working worked employment employed employ
  any employer employers without need needs needing require requires required requiring requirement
  request requesting sponsorship sponsor sponsored sponsoring visa visas immigration case status location offer
  valid active other restrictions restriction restricted unrestricted country where which what live
  located based residence reside hiring advertised outlined obtain extend renew continue maintain transfer
  order within but not if new time ever new here there hold support best describes your such
  petition company so going forward
  bist du sie sind berechtigt dem land zu arbeiten bewirbst dich haben hast eine ein einen gultige
  arbeitserlaubnis fur brauchen benotigen brauchst benotigst visum visa um der die das deutschland
  avez vous etes autorise e besoin dun dune parrainage pour travailler au en un permis travail
  tiene tienes permiso para trabajar necesita necesitas visado`);

const AUTHORIZED =
  /\b(?:authori[sz]ed|eligible|entitled|allowed|permitted|right|permission|authori[sz]ation) (?:\w+ ){0,3}?work|\b(?:legally|lawfully) (?:able to )?work|\bwork (?:authori[sz]ation|eligibility|rights|permission)\b|\bberechtigt\b.*\barbeiten\b|\bautorise e? ?a travailler\b|\bpermiso para trabajar\b/;
const SPONSOR = '(?:sponsor\\w*|parrainage)';
const NEED =
  '(?:needs?|needing|requires?|required|requiring|requesting|brauch\\w+|benotig\\w+|besoin|necesitas?)';
const NEEDS_SPONSOR = new RegExp(
  `\\b${NEED}\\b.*\\b${SPONSOR}\\b|\\b${SPONSOR}\\b.*\\brequired\\b`,
);
const NEEDS_VISA = new RegExp(
  `\\b${NEED}\\b.*\\b(?:visas?|visum|visado|permit|arbeitserlaubnis)\\b`,
);
const WITHOUT = new RegExp(`\\bwithout\\b.*\\b(?:${SPONSOR}|visas?)\\b`);
const NOT_NEEDED = new RegExp(
  `\\b(?:do|will|would) not (?:now )?(?:\\w+ ){0,6}?${NEED}\\b|\\bwont ${NEED}\\b`,
);
const HAS_PERMIT =
  /\b(?:have|hold|haben|hast|tienes?)\b.*\b(?:permit|visa|arbeitserlaubnis|visum)\b/;
const ON_A_VISA = /\bon (?:any|a) visa\b.*\bor will you (?:need|require)\b/;

/** "Are you authorized, or do you need sponsorship?" has no yes or no. */
const EITHER = /\bwork\b.*\bor (?:do|will|would) you (?:\w+ ){0,5}?(?:need|require)\b/;
const VISA_NAMES = /\b(?:opt|h1b|h 1b|tn1?|h4|l1|l2|o1|e3|f1|etc|student)\b/g;

const not = (value: boolean | null) => (value === null ? null : !value);

/** Yes, no, or null when it does not follow from what the user told us. */
function verdict(ask: string, { authorized, sponsor, citizen }: Permission): boolean | null {
  if (ON_A_VISA.test(ask)) return sponsor ? true : null;
  if (AUTHORIZED.test(ask) && WITHOUT.test(ask)) {
    if (authorized === false || sponsor) return false;
    return authorized && sponsor === false ? true : null;
  }
  if (NOT_NEEDED.test(ask)) return not(sponsor);
  if (NEEDS_SPONSOR.test(ask)) return sponsor;
  // Someone may live there on a visa of their own: only a citizen surely needs none.
  if (NEEDS_VISA.test(ask)) return sponsor ? true : citizen ? false : null;
  if (HAS_PERMIT.test(ask)) return authorized === false ? false : null;
  if (!AUTHORIZED.test(ask)) return null;
  if (/\bany employers?\b/.test(ask))
    return authorized === false ? false : authorized && sponsor === false ? true : null;
  if (/\bunrestricted\b|\bwithout (?:any )?(?:restrictions?|other)\b/.test(ask))
    return authorized === false ? false : citizen ? true : null;
  return authorized;
}

type Status =
  | 'needs_sponsor'
  | 'needs_later'
  | 'no_sponsor'
  | 'any_employer'
  | 'not_authorized'
  | 'authorized'
  | 'citizen'
  | 'other';

/** "British citizen" for a job in Canada: a citizen, but not of the country asked about. */
function isOtherCitizen(said: string, asked: string[]): boolean {
  const before = said.split(/ citizen/)[0]!.split(' ');
  const nations = before.flatMap((word, index) => {
    const pair = countryOfNationality(`${word} ${before[index + 1] ?? ''}`.trim());
    return pair ?? (word.length > 3 ? countryOfNationality(word) : null) ?? [];
  });
  return nations.length > 0 && !nations.some((nation) => asked.includes(nation));
}

/** What an option says about the user, whatever the question was. */
function statusOf(option: string, ask: Ask): Status | null {
  const { text: said, named } = plain(withoutExamples(option), ask.plan);
  const asked = scope(ask);
  if (isDecline(option)) return null;
  if (/\b(?:unknown|unsure|not sure|other|because|based on)\b/.test(said)) return 'other';
  if (named.some((one) => !asked.includes(one.code))) return 'other';
  if (/\b(?:citizen|citizenship|permanent residen\w+)\b/.test(said))
    return isOtherCitizen(said, asked) ? 'other' : 'citizen';
  if (/\bpresent employer|current employer\b/.test(said)) return 'other';
  if (
    /\bnot (?:currently )?(?:legally )?(?:authori[sz]ed|entitled|eligible|allowed|permitted)\b|\b(?:not|dont) have the (?:legal )?right\b/.test(
      said,
    )
  )
    return 'not_authorized';
  const needs = /\b(?:need|require|sponsorship|sponsor)\b/.test(said);
  if (needs && /\b(?:not|dont|without|no)\b.*\b(?:need|require|sponsor\w*)\b/.test(said))
    return /\bany employer\b/.test(said) ? 'any_employer' : 'no_sponsor';
  if (needs)
    return /\bvalid visa\b|\bauthori[sz]ed\b.*\bbut\b/.test(said) ? 'needs_later' : 'needs_sponsor';
  if (/\bany employer\b/.test(said)) return 'any_employer';
  if (/\b(?:visas?|permit)\b/.test(said)) return 'other';
  if (AUTHORIZED.test(said)) return 'authorized';
  return null;
}

/** What is true of the user, the most telling first. */
function statuses({ authorized, sponsor, citizen }: Permission): Status[] {
  if (sponsor && authorized) return ['needs_later', 'needs_sponsor'];
  if (sponsor && authorized === false) return ['needs_sponsor', 'not_authorized'];
  if (authorized === false) return ['not_authorized'];
  if (!authorized || sponsor !== false) return [];
  const free: Status[] = ['any_employer', 'no_sponsor', 'authorized'];
  return citizen ? ['citizen', ...free] : free;
}

/** Only "Yes" or "No". */
const isBare = (option: string) => /^(?:yes|no|ja|nein|oui|non|si|nee)$/.test(questionKey(option));

const STATUS_ASKED =
  /\b(?:right to work|work authori[sz]ation|work permit|visa|authori[sz]ation to work)\b.*\bstatus\b|\bstatus\b.*\bright to work\b|^work authori[sz]ation$|\bbest describes\b.*\b(?:right to work|work authori[sz]ation)\b/;

/** Allowed to work there? Needing a visa sponsored? */
export function permission(ask: Ask): Answer | null {
  const onVisa = ON_A_VISA.test(ask.ask);
  const asked = onVisa ? ask.ask.replace(VISA_NAMES, ' ') : ask.ask;
  const statusAsked = STATUS_ASKED.test(asked) && isChoice(ask);
  // "Yes" is no answer to "Work authorization status".
  if (!isChoice(ask) && !/\b(?:are|do|will|would|can) you\b/.test(asked)) return null;
  if (EITHER.test(asked) && AUTHORIZED.test(asked) && !onVisa) return null;
  const negated = /\bnot\b/.test(asked) && !NOT_NEEDED.test(asked);
  if (negated || !saysOnly(asked, WORDS)) return null;
  const there = inAll(scope(ask), ask.plan);
  if (!there) return null;
  const value = verdict(asked, there);
  if (!isChoice(ask) || ask.options.length === 0)
    return statusAsked ? null : yesNo(ask, value, WORDS);
  const aboutWork = [AUTHORIZED, NEEDS_SPONSOR, NEEDS_VISA].some((about) => about.test(asked));
  if (!statusAsked && !aboutWork && value === null) return null;

  const said = ask.options.map((option) => statusOf(option, ask));
  for (const status of statuses(there)) {
    const fitting = ask.options.filter((_, index) => said[index] === status);
    if (fitting.length === 1) {
      const says = lead(fitting[0]!);
      const opposite = ask.options.some((option) => isBare(option) && lead(option) === value);
      // "Yes, with sponsorship" next to a plain "No": both are true.
      if (value !== null && says !== null && says !== value && opposite) return null;
      return { kind: 'options', options: fitting };
    }
    if (fitting.length > 1) return only(fitting, (option) => lead(option) === value);
  }
  // Only "Yes" and "No" are left to say it.
  return only(
    ask.options,
    (option) =>
      value !== null &&
      lead(option) === value &&
      ask.options.filter((other) => lead(other) === value).length === 1 &&
      isBare(option),
  );
}

const WHICH =
  /^(?:please (?:confirm|list|state) )?(?:which|what) countries (?:are you |you are |do you have |you have )/;
/** "Which countries are you authorized to work in without sponsorship?" */
export function permittedCountries(ask: Ask): Answer | null {
  if (!isText(ask) || !WHICH.test(ask.ask) || !AUTHORIZED.test(ask.ask)) return null;
  if (!saysOnly(ask.ask, new Set([...WORDS, 'countries', 'list', 'state']))) return null;
  const free = (ask.plan.answers.workCountries ?? []).filter(
    (row) => row.authorized && row.needsSponsorship === false,
  );
  return text(free.map((row) => countryName(row.country)).join(', '));
}

const NATIONALITY =
  /^(?:(?:passport|citizenship|nationality) country|country (?:citizenship|nationality|passport)|citizenships?(?: s)?|nationalit(?:y|ies)|staatsangehorigkeit|nationalite|nacionalidad|nationaliteit)(?: select all that apply)?$/;
const CITIZEN =
  /^(?:are )?you (?:currently )?(?:an? )?(.+?) (?:citizen|national|passport holder)(?: or (?:an? )?(?:(?:lawful |COUNTRY )?permanent resident|green card holder))?$/;
const CITIZEN_OF =
  /^(?:are )?you (?:currently )?an? (?:citizen|national) of (?:the )?(?:an? member state of (?:the )?)?(COUNTRY|EUROPE)$/;

function citizenOf(who: string, ask: Ask): string | null {
  const named = ask.named[0]?.code;
  if (who === 'EUROPE') return 'EU';
  if (who === 'COUNTRY') return ask.named.length === 1 && named ? named : null;
  return ask.named.length === 0 ? countryOfNationality(who) : null;
}

/** Which passports, and "are you a citizen of X?" */
export function citizenship(ask: Ask): Answer | null {
  const passports = ask.plan.answers.citizenships ?? [];
  if (passports.length === 0) return null;
  const label = core(ask.ask);
  if (NATIONALITY.test(label)) {
    if (/\bcountry\b/.test(label) && passports.length > 1) return null;
    if (isText(ask)) return text(passports.map(countryName).join(', '));
    if (ask.field.kind === 'choice' && passports.length > 1) return null;
    const chosen = passports.flatMap((passport) => {
      const found = only(ask.options, (option) => countryOfOption(option) === passport);
      return found?.kind === 'options' ? found.options : [];
    });
    return chosen.length === passports.length ? { kind: 'options', options: chosen } : null;
  }
  // "US person" also means someone who lives there, or holds a green card.
  const person = /^are you an? COUNTRY person$/.test(ask.ask) && ask.named[0]?.code === 'US';
  const who = ask.ask.match(CITIZEN_OF)?.[1] ?? ask.ask.match(CITIZEN)?.[1];
  const country = person ? 'US' : who ? citizenOf(who, ask) : null;
  if (!country) return null;
  const citizen = passports.some((passport) =>
    country === 'EU' ? inEU(passport) : passport === country,
  );
  const orResident = person || /\bresident|green card\b/.test(ask.ask);
  if (citizen) return yesNo(ask, /\bpassport\b/.test(ask.ask) ? null : true, WORDS);
  // "The EEA" and "the EU" are often mixed up, and their rights shared.
  if (country === 'EU' && passports.some(nearEU)) return null;
  if (!orResident) return yesNo(ask, false, WORDS);
  const home = ask.plan.answers.home?.country;
  const { authorized } = permissionIn(country, ask.plan);
  return yesNo(ask, authorized === false && home !== country ? false : null, WORDS);
}
