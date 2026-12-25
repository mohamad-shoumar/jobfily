import type { AutofillPlan } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { isSo, read, type Claim, type Reading, type Standing, type Truth } from './claims';
import { countryName, countryOfOption, inEU, nationalityOf } from './countries';
import {
  answerWord,
  isChoice,
  isDecline,
  isText,
  lead,
  only,
  partsOf,
  text,
  yesNo,
} from './options';
import { core, plain, saysOnly, withoutExamples, wordSet, type Ask } from './wording';

/** May the user work there, do they need a visa, and which passports they hold. */

/** A citizen may work at home, and an EU citizen in the whole EU; an answer about it comes first. */
function standingIn(country: string, { answers }: AutofillPlan): Standing {
  const row = answers.workCountries?.find((given) => given.country === country);
  const passports = answers.citizenships ?? [];
  const citizen = passports.length === 0 ? null : passports.includes(country);
  const free = citizen === false ? inEU(country) && passports.some(inEU) : citizen;
  const authorized = row?.authorized ?? (free ? true : null);
  const sponsor = row?.needsSponsorship ?? (free && authorized ? false : null);
  return { countries: [country], passports, authorized, sponsor, citizen, free };
}

/** What is so in all of them; null where they differ. */
function standing(countries: string[], plan: AutofillPlan): Standing {
  const each = countries.map((country) => standingIn(country, plan));
  const same = (key: 'authorized' | 'sponsor' | 'citizen' | 'free') =>
    each.every((one) => one[key] === each[0]![key]) ? (each[0]?.[key] ?? null) : null;
  return {
    countries,
    passports: plan.answers.citizenships ?? [],
    authorized: same('authorized'),
    sponsor: same('sponsor'),
    citizen: same('citizen'),
    free: same('free'),
  };
}

/** Whether the user may work for this job, wherever it is, with no visa to wait for. */
export function mayStart({ plan }: Ask): boolean {
  const { authorized, sponsor } = standing(plan.job.countries, plan);
  return authorized === true && sponsor === false;
}

/** Whether the user may not work for this job yet and needs a visa sponsored first. */
export function waitsForVisa({ plan }: Ask): boolean {
  const { authorized, sponsor } = standing(plan.job.countries, plan);
  return authorized === false && sponsor === true;
}

const LIVING = '(?:live|living|reside|residing|located|based)';
const AT_HOME = new RegExp(
  `\\b(?:country|location) (?:(?:where|in which|that|which) )?you (?:are )?(?:currently )?${LIVING}\\b|\\b(?:country|location) you (?:are )?(?:currently )?apply(?:ing)? from\\b|\\bcountry of residence\\b|\\byour (?:current |home )?(?:country|location)\\b|\\bwhere you (?:are )?(?:currently )?${LIVING}\\b`,
);

/** The countries a question is about: those it names, where the user lives, or the job's. */
function scope(ask: Ask): string[] {
  const { plan } = ask;
  const { country } = plan.answers.home ?? {};
  if (ask.named.length > 0) return ask.named.map((named) => named.code);
  if (AT_HOME.test(ask.ask)) return country ? [country] : [];
  if (/\byou (?:currently )?work\b/.test(ask.ask) && !/^can you\b/.test(ask.ask)) return [];
  const elsewhere = ask.around.some((named) => !plan.job.countries.includes(named.code));
  if (elsewhere) return [];
  if (ask.ask.includes('HOMECITY'))
    return country && plan.job.countries.includes(country) ? [country] : [];
  // "The EU" stands for the job's countries there; a passport of one opens them all.
  return ask.ask.includes('EUROPE') && !plan.job.countries.every(inEU) ? [] : plan.job.countries;
}

/** "Are you a citizen or permanent resident?" */
const OF_WHERE = /^are you (?:(?:an?|or|permanent|citizen|national|resident)(?: |$))+$/;
/** Yes, no, or null when it does not follow from what the user told us. */
function verdict(reading: Reading, there: Standing, ask: Ask): Truth {
  const { claims, joined, unsure } = reading;
  const about = claims.map((claim) => claim.about);
  if (claims.length === 0 || unsure) return null;
  // "Are you on a visa, or will you need one?" is one question; "authorized, or ...?" is two.
  if (joined && about.some((one) => one !== 'holds' && one !== 'needs')) return null;
  if (joined === 'AND') return null;
  // "Authorized without sponsorship" narrows the first; anything else is a second question.
  if (!joined && claims.slice(1).some((claim) => !claim.not)) return null;
  // "Are you not authorized?": people answer either way.
  if (claims[0]!.not && !/^i /.test(ask.ask)) return null;
  if (OF_WHERE.test(ask.ask)) return null;
  // "Visa sponsorship" alone does not say what is asked.
  if (claims.some((claim) => claim.about === 'sponsored' && !claim.not)) return null;
  // A citizen has no permit, but "No" reads as if they may not work.
  if (there.free && about.length === 1 && about[0] === 'holds') return null;
  const so = isSo(reading, there);
  // "Are you on a visa?" is about the country they are in.
  const atHome = there.countries.every((country) => country === ask.plan.answers.home?.country);
  return !so && about.includes('holds') && !atHome && ask.named.length === 0 ? null : so;
}

/** "I do", "I will not": the answer word again. */
const ECHO =
  /^(?:i )?(?:(?:do|will|would|am|can)( not)?|(dont|wont|wouldnt|cannot|cant|im not))(?: (?:need|require)(?: (?:it|one|this))?)?$/;
/** Whether a text only says yes (true) or no again; undefined when it says more. */
function echoes(said: string): boolean | undefined {
  const found = said.match(ECHO);
  return found ? (found[1] ?? found[2]) === undefined : undefined;
}
/** Never what a user who told us says. */
const NOT_SAID =
  /\b(?:unknown|unsure|not sure|dont know|do not know|discuss)\b|^(?:(?:i )?(?:have |hold )?(?:an? )?other\b.*|none of (?:the above|these)|n a|not applicable)$/;

/**
 * Words that join two statements: "a citizen with a visa", but not "now and in the future"; and where a
 * new one starts with "I" or "has".
 */
const JOINS =
  /\b(?:but|as|because|since|while|with)\b|\band\b(?!\s+(?:or|in (?:the )?future|later)\b)|\s(?=I(?:['’]\w+)?\s)|[/&+]/i;
/** "Citizen/resident" is one of the two; "needs a visa/has one" says two things. */
const EITHER = /\s*\/\s*(?!(?:i|i['’]\w+|has|have|holds?|holding|on|currently|already)\b)/gi;
/** Who has sponsorship, or works with it, may need none from this company. */
const HAS_SPONSOR =
  /\b(?:have|has|had|got|with|under|already|received) (?:(?:visa|work|employer|current) )*sponsorship\b(?! (?:needs?|needed|required?|requirements?))/i;
/** What only someone with a visa asks for; "obtain, extend or renew" is for everyone. */
const HAS_ONE = /\b(?:transfer\w*|renew\w*|exten[ds]\w*|continu\w+|maintain\w*|remain)\b/;
const ONLY_PLACES = /^(?:(?:in|for|within|of|to|the|or) |COUNTRY(?: |$)|EUROPE(?: |$))+$/;

/** Whether one part of an option is so: "I have an H-1B". */
function partIsSo(part: string, there: Standing, plan: AutofillPlan): Truth {
  const { text: said, named } = plain(part, plan);
  const reading = read(said, named, there.countries);
  if (reading.claims.length === 0) {
    // "(UK)" repeats where; "currently in the UK" says more.
    const repeats = ONLY_PLACES.test(`${said} `) && !reading.unsure;
    return repeats && (there.free || !said.includes('EUROPE')) ? true : null;
  }
  const so = isSo(reading, there);
  if (so && HAS_ONE.test(said) && !/\bobtain\b/.test(said)) return null;
  const [{ about, what, not: denied }, ...others] = reading.claims as [Claim, ...Claim[]];
  if (others.length > 0) return so;
  // "Sponsored" says they have a visa; "sponsorship" that they need one.
  if (about === 'sponsored' && /\bsponsored\b/.test(said)) return there.free ? denied : null;
  // True of a citizen too, but it reads as if they may not work.
  if (denied && about === 'holds' && there.free) return null;
  return denied && what === 'RESIDENT' ? null : so;
}

/** Whether every part of a text is so. */
function allSo(text: string, says: Truth, there: Standing, plan: AutofillPlan): Truth {
  // In "Yes, I do, and ..." the first part is the answer word again.
  const parts = partsOf(text, JOINS).filter((part) => echoes(plain(part, plan).text) !== says);
  const truths = parts.map((part) => partIsSo(part, there, plan));
  // "A citizen, a resident, or a refugee" lists people, of whom the user may be one.
  if (truths.includes(false)) return parts.length > 1 && /,.*\bor\b/i.test(text) ? null : false;
  return truths.length === 0 || truths.includes(null) ? null : true;
}

/** Whether an option is so: its yes or no, and all it says after it. */
function optionIsSo(option: string, value: Truth, there: Standing, plan: AutofillPlan): Truth {
  const { says, rest } = answerWord(withoutExamples(option));
  const { text: said } = plain(rest, plan);
  if (isDecline(option) || NOT_SAID.test(said)) return false;
  const answers = says === null ? true : value === null ? null : says === value;
  if (said === '' || (says !== null && echoes(said) === says)) return answers;
  if (HAS_SPONSOR.test(rest)) return null;
  // "Not a citizen / resident" may mean either.
  const adds = allSo(rest.replace(EITHER, ' or '), says, there, plan);
  const isDenied = /^(?:i am |im )?(?:not|non|no)\b/.test(said) && rest.includes('/');
  if (isDenied && adds !== allSo(rest.replace(/\//g, ','), says, there, plan)) return null;
  // "No, I need a visa" may be meant by someone whose answer is yes, for now.
  if (answers === false) return adds ? null : false;
  return adds === false ? false : answers && adds;
}

const STATUS_ASKED =
  /\b(?:right to work|work authori[sz]ation|work permit|visa|authori[sz]ation to work)\b.*\bstatus\b|\bstatus\b.*\bright to work\b|^work authori[sz]ation$|\bbest describes\b.*\b(?:right to work|work authori[sz]ation)\b/;

const WHETHER = /^(?:please )?(?:indicate|confirm|state|tell us|let us know) (?:if|whether) /;
/** Allowed to work there? Needing a visa sponsored? */
export function permission(ask: Ask): Answer | null {
  const isAsked = /\b(?:are|do|will|would|can) you\b/.test(ask.ask);
  // "Work authorization: yes, no" asks for no status.
  const statusAsked =
    !isAsked && STATUS_ASKED.test(ask.ask) && ask.options.some((option) => lead(option) === null);
  if (!isAsked && !isChoice(ask)) return null;
  const countries = scope(ask);
  const there = standing(countries, ask.plan);
  if (statusAsked) return onlyTrue(ask, null, there);
  const asked = ask.ask.replace(WHETHER, '').replace(/\bHOMECITY\b/, '');
  const reading = read(asked, ask.named, countries);
  const value = verdict(reading, there, ask);
  if (value === null) return null;
  // "No" about the country they live in reads as if they needed no visa for a job abroad.
  const abroad =
    AT_HOME.test(ask.ask) && !ask.plan.job.countries.every((job) => job === countries[0]);
  if (abroad && reading.claims.some(({ about }) => about === 'needs')) return null;
  if (ask.options.length === 0) return yesNo(ask, value, new Set());
  return onlyTrue(ask, value, there);
}

/** The option that is so, when every other one is not. */
function onlyTrue({ options, plan }: Ask, value: Truth, there: Standing): Answer | null {
  const truths = options.map((option) => optionIsSo(option, value, there, plan));
  return truths.includes(null) ? null : only(options, (option) => truths[options.indexOf(option)]!);
}

const WHICH =
  /^(?:please (?:confirm|list|state) )?(?:which|what) countries (?=(?:are you|you are|do you have|you have) )/;
/** "Which countries are you authorized to work in without sponsorship?" */
export function permittedCountries(ask: Ask): Answer | null {
  if (!isText(ask) || !WHICH.test(ask.ask)) return null;
  const { claims, joined, unsure, lost } = read(ask.ask.replace(WHICH, ''), [], []);
  const [first, second] = claims;
  if (first?.about !== 'allowed' || first.not || claims.length > 2) return null;
  if (joined || unsure || lost || (second && !second.not)) return null;
  const allowed = (ask.plan.answers.workCountries ?? []).filter((row) => row.authorized);
  const free = allowed.filter((row) => row.needsSponsorship === false);
  // A country where they need a visa later belongs to only one of the two lists.
  if (!second && free.length < allowed.length) return null;
  return text(free.map((row) => countryName(row.country)).join(', '));
}

const NATIONALITY =
  /^(?:(?:passport|citizenship|nationality) country|country (?:citizenship|nationality|passport)|citizenships?(?: s)?|nationalit(?:y|ies)|staatsangehorigkeit|nationalite|nacionalidad|nationaliteit)(?: select all that apply)?$/;

/** Which passports. "Are you a citizen of X?" is in `permission`. */
export function citizenship(ask: Ask): Answer | null {
  const passports = ask.plan.answers.citizenships ?? [];
  const label = core(ask.ask);
  if (passports.length === 0 || !NATIONALITY.test(label)) return null;
  if (/\bcountry\b/.test(label) && passports.length > 1) return null;
  if (isText(ask)) return text(passports.map(countryName).join(', '));
  if (ask.field.kind === 'choice' && passports.length > 1) return null;
  const chosen = passports.flatMap((passport) => {
    const found = only(ask.options, (option) => countryOfOption(option) === passport);
    return found?.kind === 'options' ? found.options : [];
  });
  return chosen.length === passports.length ? { kind: 'options', options: chosen } : null;
}

/** Short names, as people write them after "in" and before "citizen". */
const SHORT: Record<string, string> = { GB: 'UK', US: 'US', AE: 'UAE' };
const WITH_THE =
  /^(?:United|Netherlands|Philippines|Czech Republic|Dominican Republic|Bahamas|Gambia|Maldives)\b|\bIslands$/;
/** "the UK", "Germany". */
function placeOf(code: string): string {
  const short = SHORT[code];
  if (short) return `the ${short}`;
  const name = countryName(code);
  return WITH_THE.test(name) ? `the ${name}` : name;
}

/** The one country a question in words is about. */
function oneCountry(ask: Ask): string | null {
  const countries = scope(ask);
  return countries.length === 1 ? countries[0]! : null;
}

const STATUS_IN_WORDS = /\b(?:visa|immigration|work authori[sz]ation|right to work|work permit)\b/;
const STATUS_WORDS = wordSet(`what current currently visa status legal legally right rights to work
  in COUNTRY immigration authorization authorisation permit`);
/** "What is your current visa status or legal right to work in the UK?", in a box for words. */
export function statusInWords(ask: Ask): Answer | null {
  const asked = ask.ask;
  if (!isText(ask) || !STATUS_IN_WORDS.test(asked) || !saysOnly(asked, STATUS_WORDS)) return null;
  if (/\b(?:are|do|does|will|would|can|have|has) you\b/.test(asked)) return null;
  const country = oneCountry(ask);
  if (!country) return null;
  const { citizen, authorized, sponsor } = standingIn(country, ask.plan);
  const nationality = SHORT[country] ?? nationalityOf(country);
  if (citizen && authorized !== false && sponsor !== true && nationality)
    return text(`${nationality} citizen.`);
  if (authorized === true && sponsor === false)
    return text(`I have the right to work in ${placeOf(country)} without sponsorship.`);
  if (authorized === false && sponsor === true)
    return text(`No visa. I would need sponsorship to work in ${placeOf(country)}.`);
  return null;
}

const IF_SPONSORED =
  /^if you (?:will |would |do )?(?:require|need) (?:(?:a )?(?:visa|work) )?sponsorship\b/;
const DETAILS_WORDS = wordSet(`if will would require need visa work sponsorship in COUNTRY details
  detail when type kind`);
/** "If you will require sponsorship, please give details of when, and the visa type." */
export function sponsorshipDetails(ask: Ask): Answer | null {
  const asked = ask.ask;
  if (!isText(ask) || !IF_SPONSORED.test(asked) || !saysOnly(asked, DETAILS_WORDS)) return null;
  const country = oneCountry(ask);
  if (!country) return null;
  const { authorized, sponsor } = standingIn(country, ask.plan);
  // From the start, since they may not work there now; which visa, nobody said.
  return authorized === false && sponsor === true
    ? text(
        `I would need sponsorship from the start; I don't hold a work visa for ${placeOf(country)}.`,
      )
    : null;
}
