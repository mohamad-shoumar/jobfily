import { plainWords, type AutofillPlan } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { countryName, currencyOf } from './countries';
import { bandOf, isChoice, isText, only, text, yesNo, type Band } from './options';
import { mayStart, waitsForVisa } from './permission';
import { core, isPlace, saysOnly, withoutOffer, wordSet, type Ask } from './wording';

/** The terms the user would work on: pay, when they can start, and where. */

type Language = 'en' | 'de' | 'fr' | 'es';
const languageOf = (ask: string): Language =>
  /\b(?:gehalts?\w*|kundigungsfrist|fruh\w+|eintritts\w+|verfugbar\w*|ab wann|wann|brutto)\b/.test(
    ask,
  )
    ? 'de'
    : /\b(?:salariales$|pretentions|preavis|disponibilite|date de debut|salaire|remuneration souhaitee)\b/.test(
          ask,
        ) && !/\bexpectativas\b/.test(ask)
      ? 'fr'
      : /\b(?:expectativas|preaviso|fecha|sueldo|salario)\b/.test(ask)
        ? 'es'
        : 'en';

// Pay

const PAY =
  /\b(?:salary|salaries|compensation|remuneration|pay|wages?|rate|gehalts\w+|salariales|salaire|sueldo)\b/;
const PAY_WANTED =
  /\b(?:expect\w*|desired|seeking|target|requirements?|asking|gehaltsvorstellung\w*|gehaltswunsch|pretentions|expectativas|souhaite\w*)\b/;
const PAY_NOW = /\b(?:current|present)\b/;
const PAY_WORDS = wordSet(`salary compensation remuneration pay wage wages rate gehaltsvorstellung
  gehaltsvorstellungen gehaltswunsch pretentions salariales expectativas expectation expectations expected
  expecting desired seeking target requirement requirements asking annual annually yearly year annum per
  monthly month hourly hour gross base fixed full time equivalent basis 100 brutto jahr pro p currently
  current present what gbp usd eur cad aud chf inr pln sek nok dkk sgd aed nzd ils brl mxn czk huf ron
  jpy zar euro euros pounds if COUNTRY`);
const CODES =
  /\b(?:GBP|USD|EUR|CAD|AUD|CHF|INR|PLN|SEK|NOK|DKK|SGD|AED|NZD|ILS|BRL|MXN|CZK|HUF|RON|JPY|ZAR|HKD|SAR|QAR)\b/gi;
const DOLLARS = ['USD', 'CAD', 'AUD', 'NZD', 'SGD', 'HKD'];

type Pay = NonNullable<AutofillPlan['answers']['pay']>;

/** Whether a text's currency is the user's: null when it states none. */
function sameCurrency(written: string, currency: string, plan: AutofillPlan): boolean | null {
  const codes = written.match(CODES) ?? [];
  if (codes.length > 0) return codes.every((code) => code.toUpperCase() === currency);
  if (/£|\bpounds?\b/i.test(written)) return currency === 'GBP';
  if (/€|\beuros?\b/i.test(written)) return currency === 'EUR';
  if (/₹|\blakhs?\b|\blpa\b/i.test(written)) return currency === 'INR';
  if (/\$|\bdollars?\b/i.test(written))
    return DOLLARS.includes(currency) && jobPaysIn(currency, plan);
  return /[¥₪₺₩]|zł|\bkr\b/i.test(written) ? false : null;
}
const jobPaysIn = (currency: string, { job }: AutofillPlan) =>
  job.countries.length > 0 && job.countries.every((country) => currencyOf(country) === currency);

/**
 * Whether pay the user wrote down is in the currency the question names, or else the job's. An answer
 * that names another currency is not, whatever the question says.
 */
export function isPaidThere(question: string, answer: string, plan: AutofillPlan): boolean {
  const asked = new Set((question.match(CODES) ?? []).map((code) => code.toUpperCase()));
  if (asked.size > 1) return true;
  const [currency, ...others] =
    asked.size > 0 ? asked : new Set(plan.job.countries.map(currencyOf));
  if (!currency || others.length > 0) return false;
  // A bare "$" is an American one, also for a job in Canada.
  if (currency !== 'USD' && /(?<![A-Z])\$/.test(`${question} ${answer}`)) return false;
  const said = [question, answer].map((text) => sameCurrency(text, currency, plan));
  return said.includes(true) && !said.includes(false);
}

function periodIn(ask: string): Pay['period'] | 'other' {
  const found = [
    /\b(?:annual\w*|year\w*|annum|jahr\w*|p a)\b/.test(ask) ? ('year' as const) : null,
    /\b(?:month\w*|monat\w*)\b/.test(ask) ? ('month' as const) : null,
    /\bhour\w*\b/.test(ask) ? ('hour' as const) : null,
    /\b(?:dai?ly|day|week\w*)\b/.test(ask) ? ('other' as const) : null,
  ].filter((period) => period !== null);
  return found.length > 1 ? 'other' : (found[0] ?? null);
}

const PER = {
  en: { year: 'per year', month: 'per month', hour: 'per hour' },
  de: { year: 'pro Jahr', month: 'pro Monat', hour: 'pro Stunde' },
  fr: { year: 'par an', month: 'par mois', hour: 'par heure' },
  es: { year: 'al año', month: 'al mes', hour: 'por hora' },
};

const PAY_BAND = {
  year: wordSet('gross per a year annum annual annually yearly pa p pro jahr'),
  month: wordSet('gross per a month monthly pro monat'),
  hour: wordSet('gross per an hour hourly pro stunde'),
};

export function pay(ask: Ask): Answer | null {
  const { currency, period, ask: wanted, current } = ask.plan.answers.pay ?? {};
  if (!currency || !period || !PAY.test(ask.ask) || !saysOnly(ask.ask, PAY_WORDS)) return null;
  const wants = PAY_WANTED.test(ask.ask);
  const now = PAY_NOW.test(ask.ask);
  if (wants === now) return null;
  // A bare "rate" may be per hour or per day.
  if (/\brate\b/.test(ask.ask) && !periodIn(ask.ask)) return null;
  const amount = wants ? wanted : current;
  const stated = periodIn(ask.ask);
  const written = `${ask.whole} ${ask.options.join(' ')}`;
  if (!amount || (stated !== null && stated !== period)) return null;
  // What they ask for in one country says little about another.
  if (!(sameCurrency(written, currency, ask.plan) ?? jobPaysIn(currency, ask.plan))) return null;
  if (isText(ask)) return text(`${amount} ${currency} ${PER[languageOf(ask.ask)][period]}`);
  // A bare figure is read per year.
  if ((stated ?? 'year') !== period) return null;
  if (ask.field.kind === 'number') return text(String(amount));
  if (ask.field.kind !== 'choice') return null;
  return only(ask.options, (option) => {
    const band = bandOf(option, PAY_BAND[period]);
    return band !== null && band.low <= amount && amount <= band.high;
  });
}

export interface PayWanted {
  ask: number;
  currency: string;
  period: 'year' | 'month' | 'hour';
}

/** What an answer about pay may say besides one sum. */
const PAY_SAID = wordSet(`per a an year years annual annually yearly annum pa p month months monthly
  hour hourly gross brutto base salary pro jahr monat stunde euro euros pound pounds dollar dollars`);
/** Pay in these is said per year: a bare sum of 20,000 or more is a year's. */
const SAID_PER_YEAR = ['USD', 'GBP', 'EUR', 'CAD', 'AUD', 'CHF', 'NZD'];

/** The one currency a text names, the job's when it names none; null when that is not clear. */
function currencyNamed(written: string, plan: AutofillPlan): string | null {
  const named = new Set((written.match(CODES) ?? []).map((code) => code.toUpperCase()));
  if (/£|\bpounds?\b/i.test(written)) named.add('GBP');
  if (/€|\beuros?\b/i.test(written)) named.add('EUR');
  if (/₹/.test(written)) named.add('INR');
  // A bare "$" is an American one: only a job in the United States makes it clear.
  if (/\$|\bdollars?\b/i.test(written)) named.add(jobPaysIn('USD', plan) ? 'USD' : '?');
  if (named.size > 0) return named.size === 1 && !named.has('?') ? [...named][0]! : null;
  const theJobs = new Set(plan.job.countries.map(currencyOf));
  const [only] = theJobs;
  return theJobs.size === 1 && only ? only : null;
}

/**
 * The pay asked for that an answer to "what pay do you expect?" states, as the profile keeps it: one
 * whole sum, a currency the answer or the job makes clear, and a period it says (a bare large sum is
 * a year's). Null when any of it is not clear.
 */
export function payWanted(ask: Ask, answer: string): PayWanted | null {
  if (!PAY.test(ask.ask) || !saysOnly(ask.ask, PAY_WORDS)) return null;
  if (!PAY_WANTED.test(ask.ask) || PAY_NOW.test(ask.ask) || /\brate\b/.test(ask.ask)) return null;
  const band = bandOf(answer, PAY_SAID);
  if (!band || band.low !== band.high || !Number.isInteger(band.low) || band.low < 1) return null;
  const currency = currencyNamed(`${ask.whole} ${answer}`, ask.plan);
  if (!currency) return null;
  const stated = periodIn(plainWords(`${ask.ask} ${answer}`));
  const period =
    stated ?? (band.low >= 20_000 && SAID_PER_YEAR.includes(currency) ? 'year' : 'other');
  return period === 'other' ? null : { ask: band.low, currency, period };
}

// When

type Notice = NonNullable<NonNullable<AutofillPlan['answers']['work']>['noticePeriod']>;
const NOTICE: Record<
  Notice,
  { days: Band; length: Record<Language, string>; wait: [number, number] | null }
> = {
  now: {
    days: { low: 0, high: 0 },
    length: { en: '', de: '', fr: '', es: '' },
    wait: [0, 0],
  },
  one_week: {
    days: { low: 7, high: 7 },
    length: { en: '1 week', de: '1 Woche', fr: '1 semaine', es: '1 semana' },
    wait: [7, 0],
  },
  two_weeks: {
    days: { low: 14, high: 14 },
    length: { en: '2 weeks', de: '2 Wochen', fr: '2 semaines', es: '2 semanas' },
    wait: [14, 0],
  },
  // A month is also "4 weeks" and "30 days".
  one_month: {
    days: { low: 28, high: 31 },
    length: { en: '1 month', de: '1 Monat', fr: '1 mois', es: '1 mes' },
    wait: [0, 1],
  },
  two_months: {
    days: { low: 56, high: 62 },
    length: { en: '2 months', de: '2 Monate', fr: '2 mois', es: '2 meses' },
    wait: [0, 2],
  },
  three_months_or_more: {
    days: { low: 90, high: Infinity },
    length: {
      en: '3 months or more',
      de: '3 Monate oder mehr',
      fr: '3 mois ou plus',
      es: '3 meses o más',
    },
    wait: null,
  },
};
const AT_ONCE: Record<Language, string> = {
  en: 'Immediately',
  de: 'Sofort',
  fr: 'Immédiatement',
  es: 'Inmediatamente',
};
/** The second half only where no visa comes first. */
const NO_NOTICE: Record<Language, [string, string]> = {
  en: ['None', ', I can start immediately'],
  de: ['Keine', ', ich kann sofort anfangen'],
  fr: ['Aucun', ', je peux commencer immédiatement'],
  es: ['Ninguno', ', puedo empezar de inmediato'],
};
/** The notice as a sentence, before the visa that must come first. */
function noticeSaid(notice: Notice, language: Language): string {
  const { length } = NOTICE[notice];
  if (language === 'en') {
    if (notice === 'now') return 'No notice period.';
    if (notice === 'three_months_or_more') return "3 months' notice or more.";
    return `${length.en}${length.en.startsWith('1 ') ? "'s" : "'"} notice.`;
  }
  const none = { de: 'Keine Kündigungsfrist.', fr: 'Aucun préavis.', es: 'Sin preaviso.' };
  const named = { de: 'Kündigungsfrist:', fr: 'Préavis :', es: 'Preaviso:' };
  return notice === 'now' ? none[language] : `${named[language]} ${length[language]}.`;
}
const VISA_FIRST: Record<Language, string> = {
  en: 'I would also need visa sponsorship before starting.',
  de: 'Vor dem Start bräuchte ich außerdem ein Visum mit Sponsoring.',
  fr: "J'aurais aussi besoin d'un parrainage de visa avant de commencer.",
  es: 'También necesitaría patrocinio de visa antes de empezar.',
};
const AFTER_OFFER: Record<Language, string> = {
  en: 'after an offer',
  de: 'nach Zusage',
  fr: 'après une offre',
  es: 'tras una oferta',
};

const NOTICE_ASKED = /\b(?:notice|kundigungsfrist|preavis|preaviso|opzegtermijn)\b/;
const START_ASKED =
  /\b(?:start date|date (?:of )?(?:start|joining)|start|join|available|availability|begin|starting date|eintritts(?:datum|termin)|startdatum|verfugbar\w*|disponibilite|date de debut|fecha de inicio)\b/;
const START_LABEL =
  /^(?:(?:possible|earliest|expected|available|fruhest\w*|fruhstmoglich\w*) )*(?:start date|starting date|availability|start|date available|date available to start|eintritts(?:datum|termin)|startdatum|disponibilite|date de debut|fecha de inicio)(?: (?:role|new role))?$/;
/** The day they would like best, or one that may be of anything: "Availability" for an interview? */
const NOT_THE_EARLIEST =
  /\b(?:preferred|desired|expected|target|ideal\w*|intended|gewunscht\w*)\b|\blike to\b|^(?:start(?:ing)? date|date of joining|availability|startdatum)$/;
const YES_OR_NO = /^(?:are|is|do|does|have|can|could|will|would) (?:you|your|there|the|this)\b/;
const START_QUESTION =
  /\b(?:when|by when|how soon|earliest|availability to|in how many (?:days|weeks|months)|ab wann)\b/;
const WHEN_WORDS =
  wordSet(`notice period availability available avaliable able start starting join joining begin date
  when how soon much long many days weeks months what if successful new earliest possible
  expected details detail most likely current currently any give serve required
  need kundigungsfrist preavis preaviso opzegtermijn fruhstmoglicher fruhestmoglicher
  fruhestes eintrittsdatum eintrittstermin startdatum verfugbarkeit ab wann disponibilite de debut fecha
  inicio be`);

const HOLIDAYS = ['12-25', '12-26', '01-01'];
/** The first working day after the notice, as if the offer came today, and never today itself. */
function firstDay(today: Date, [days, months]: [number, number]): string {
  const lastOfMonth = new Date(today.getFullYear(), today.getMonth() + months + 1, 0).getDate();
  const day = Math.min(today.getDate(), lastOfMonth) + days;
  const date = new Date(today.getFullYear(), today.getMonth() + months, day);
  const isOff = () =>
    date <= today || [0, 6].includes(date.getDay()) || HOLIDAYS.includes(isoDate(date).slice(5));
  while (isOff()) date.setDate(date.getDate() + 1);
  return isoDate(date);
}
const two = (value: number) => String(value).padStart(2, '0');
const isoDate = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

const UNITS = { day: 1, week: 7, month: 30 };
const NOTICE_BAND = wordSet(
  'notice period tag tage tagen woche wochen monat monate monaten of a in',
);
const NONE =
  /^(?:(?:none|keine|(?:i (?:do not|dont) have a|i have no|no) notice(?: period)?(?: required)?|immediate joiner|available|verfugbar|start|can start|i can start|sofort|immediate(?:ly)?|now|right away|asap)(?: |$))+$/;
/** The days an option of a notice period stands for. */
function daysOf(option: string): (Band & { inMonths?: boolean }) | null {
  const key = plainWords(option);
  if (NONE.test(key) && !/^(?:(?:i )?(?:can )?start|available|verfugbar)$/.test(key))
    return { low: 0, high: 0 };
  const units = [...key.matchAll(/\b(day|week|month|tag|woche|monat)(?:e?s|e?n|e)?\b/g)];
  const unit = { ...UNITS, tag: 1, woche: 7, monat: 30 }[units[0]?.[1] ?? ''];
  const band = bandOf(option.replace(/\b(?:day|week|month)s?\b/i, ' '), NOTICE_BAND);
  if (!unit || !band || units.length > 1) return null;
  const low = band.low * unit;
  // "Less than 1 month" stops short of "4 weeks".
  const whole = Number.isInteger(band.high) || band.high === Infinity;
  return { low, high: whole ? band.high * unit : band.high * unit - 2, inMonths: unit === 30 };
}

/**
 * The option a notice falls in. Of "within 1 month" and "within 3 months" it is the shorter; "three
 * months or more" needs an option as open as that.
 */
function noticeOption(options: string[], notice: Notice): Answer | null {
  const fitting = options.flatMap((option) => {
    const band = daysOf(option);
    // One month is not "more than 1 month", though it may be 31 days.
    const months = notice === 'one_month' ? 30 : notice === 'two_months' ? 60 : null;
    const { low, high } =
      band?.inMonths && months ? { low: months, high: months } : NOTICE[notice].days;
    const fits =
      band !== null &&
      band.low <= (high === Infinity ? low : high) &&
      band.high >= (high === Infinity ? high : low);
    return fits ? [{ option, ...band }] : [];
  });
  const upTo = fitting.every((one) => one.low === 0);
  const shortest = Math.min(...fitting.map((one) => one.high));
  const left = upTo ? fitting.filter((one) => one.high === shortest) : fitting;
  return only(
    left.map((one) => one.option),
    () => true,
  );
}

/** How long their notice is, anywhere; when they can start, only where no visa comes first. */
export function start(ask: Ask): Answer | null {
  const notice = ask.plan.answers.work?.noticePeriod;
  const asked = withoutOffer(ask.ask).replace(/ (?:with|to|for) your current employer\b/, '');
  const label = core(asked);
  const aboutNotice = NOTICE_ASKED.test(asked);
  const aboutStart = START_ASKED.test(asked);
  const understood =
    aboutNotice || START_LABEL.test(label) || (aboutStart && START_QUESTION.test(asked));
  if (!notice || !understood || !saysOnly(asked, WHEN_WORDS)) return null;
  if (YES_OR_NO.test(asked) || NOT_THE_EARLIEST.test(label)) return null;
  const free = mayStart(ask);
  // Asked with the notice, a start that waits for a visa is said in words; never as a day.
  const visaFirst = !free && aboutNotice && aboutStart && waitsForVisa(ask);
  if (aboutStart && !free && !visaFirst) return null;

  // "When does your notice start?" asks for a day nobody gave.
  if (
    /^when\b.*\bnotice\b|\bearliest\b.*\bgive notice\b|\bnotice (?:period )?(?:start|begin|end)s?\b/.test(
      asked,
    )
  )
    return null;
  const { days, length, wait } = NOTICE[notice];
  const language = languageOf(asked);
  if (visaFirst) {
    const isWords = isText(ask) && !/\b(?:how many|dd|tt|mm|yyyy)\b/i.test(`${asked} ${ask.whole}`);
    return isWords ? text(`${noticeSaid(notice, language)} ${VISA_FIRST[language]}`) : null;
  }
  if (ask.field.kind === 'date')
    return wait && !aboutNotice ? { kind: 'date', date: firstDay(ask.today, wait) } : null;
  if (ask.field.kind === 'choice' || ask.field.kind === 'multi_choice')
    return noticeOption(ask.options, notice);
  const unit = asked.match(/\bhow many (day|week|month)s\b|\b(day|week|month)s\b/);
  if (unit) {
    const size = UNITS[(unit[1] ?? unit[2]) as keyof typeof UNITS];
    const middle = notice === 'one_month' ? 30 : notice === 'two_months' ? 60 : days.low;
    return wait && middle % size === 0 ? text(String(middle / size)) : null;
  }
  // A day in digits is a date nobody gave.
  if (!isText(ask) || /\b(?:dd|tt|mm|yyyy)\b/i.test(ask.whole)) return null;
  if (aboutNotice && notice !== 'now') return text(length[language]);
  if (aboutNotice) return text(NO_NOTICE[language].slice(0, free ? 2 : 1).join(''));
  return text(
    notice === 'now' ? AT_ONCE[language] : `${length[language]} ${AFTER_OFFER[language]}`,
  );
}

const SPELLED = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, eight: 8, twelve: 12 };
const NOTICES = Object.keys(NOTICE) as Notice[];

/**
 * The notice period an answer to "what is your notice period?" states, as the profile keeps it: the
 * option chosen when only that period leads to it, or a length that falls in one period only. Null
 * when that is not clear: "5 weeks", "1-2 months", "it depends".
 */
export function noticeStated(ask: Ask, answer: string): Notice | null {
  const asked = withoutOffer(ask.ask).replace(/ (?:with|to|for) your current employer\b/, '');
  if (!NOTICE_ASKED.test(asked) || !saysOnly(asked, WHEN_WORDS) || YES_OR_NO.test(asked))
    return null;
  if (/^when\b|\bnotice (?:period )?(?:start|begin|end)s?\b/.test(asked)) return null;
  if (isChoice(ask)) {
    const leadsTo = (notice: Notice) => {
      const chosen = noticeOption(ask.options, notice);
      return chosen?.kind === 'options' && chosen.options.join('\n') === answer;
    };
    const found = NOTICES.filter(leadsTo);
    return found.length === 1 ? found[0]! : null;
  }
  if (!isText(ask)) return null;
  const spelled = answer.replace(
    /\b(one|two|three|four|five|six|eight|twelve)\b/gi,
    (word) => `${SPELLED[word.toLowerCase() as keyof typeof SPELLED]}`,
  );
  const band = daysOf(spelled);
  if (!band || band.low !== band.high) return null;
  const found = NOTICES.filter((notice) => {
    const { low, high } = NOTICE[notice].days;
    return low <= band.low && band.low <= high;
  });
  return found.length === 1 ? found[0]! : null;
}

// Where

const READY = `able willing open ok okay happy comfortable prepared interested considering consider`;
const IS_READY = new RegExp(`\\b(?:${READY.replace(/ /g, '|')})\\b`);
/** "Would you ...?", "Are you happy to ...?": not "Do you ...?", which asks what they do today. */
const isOffer = (asked: string) =>
  /^(?:would|will|can|could) you\b/.test(asked) ||
  (/^(?:are you|willing|able|open)\b/.test(asked) && IS_READY.test(asked));
/** Where the user lives is in a country of the job. */
const livesThere = ({ plan }: Ask) => {
  const country = plan.answers.home?.country;
  return country ? plan.job.countries.includes(country) : null;
};

const RELOCATE_WORDS =
  wordSet(`${READY} relocate relocating relocation moving move currently located based
  live living in COUNTRY HOMECITY work office`);
const RELOCATE_AGAIN = wordSet(`${READY} relocate relocating relocation moving move`);
/** Moving to this job's country, where the user would work: "the right job" is not in any other. */
function wouldWorkThere({ plan, named }: Ask): boolean {
  const { workCountries, home } = plan.answers;
  const wanted = [home?.country, ...(workCountries ?? []).map(({ country }) => country)];
  const { countries } = plan.job;
  return (
    countries.length > 0 &&
    countries.every((country) => wanted.includes(country)) &&
    named.every(({ code }) => countries.includes(code))
  );
}
export function relocate(ask: Ask): Answer | null {
  const asked = withoutOffer(ask.ask).replace(/ for (?:this|the) (?:role|position|job)$/, '');
  const ready = ask.plan.answers.work?.relocate;
  if (ready === null || ready === undefined || !/\brelocat\w+\b/.test(asked) || !isOffer(asked))
    return null;
  const destination = asked.match(/\brelocat\w+ to (?:the )?(.+)$/)?.[1];
  const around = destination ? asked.replace(destination, ' ') : asked;
  const known = !destination || isPlace(destination, ask);
  // "Would you have to?" and "Would you be relocating?" ask where they live, or what they plan.
  if (!known || /\b(?:not|from|have to|need to|be relocating|are you considering)\b/.test(asked))
    return null;
  if (!saysOnly(around.replace(/\s+/g, ' '), RELOCATE_WORDS)) return null;
  // "Are you in Spain, or willing to relocate?" names where to all the same.
  const isAnywhere = !destination && ask.named.length === 0;
  if (ready) return yesNo(ask, isAnywhere || wouldWorkThere(ask) || null, RELOCATE_AGAIN);
  // "No" is wrong for someone who lives there already.
  const { region, country } = ask.plan.answers.home ?? {};
  const mayLiveThere =
    /\b(?:located|based|live|living|or|currently|in)\b/.test(around) ||
    ask.named.some(({ code }) => code === country) ||
    (!!region && asked.includes(plainWords(region)));
  const isFar = livesThere(ask) === false && !/\b(?:HOMECITY|EUROPE|europe|region)\b/.test(asked);
  return yesNo(ask, (!destination || isFar) && !mayLiveThere ? false : null, RELOCATE_AGAIN);
}

const ONSITE_WORDS =
  wordSet(`${READY} commit commute commuting work working come coming go going into office
  offices onsite site person hybrid basis model environment setup schedule arrangement days day week
  times time x2 x3 x4 x5 per every each daily 1 2 3 4 5 one two three four five full once twice least
  PLACE HOMECITY COUNTRY currently required`);
const ONSITE_AGAIN = wordSet(`${READY} work working come office offices onsite on site`);
const PLACE =
  /\b(?:in|from|at|our|the|to|is)\s+((?:\p{Lu}[\p{L}.']+)(?:(?:,\s+|\s|-)\p{Lu}[\p{L}.']+)*)/gu;
/** The places a text names, each in the plain form: "dublin ohio". */
const placesIn = (written: string) =>
  [...written.matchAll(PLACE)].map(([, named = '']) => plainWords(named));
/** More than the two or three days a week that "hybrid" means, or a promise. */
const A_LOT =
  /\b(?:(?:x ?)?[4-7]|four|five|six|seven) ?(?:x\b|(?:\w+ ){0,2}(?:days?|times?)\b)|\b(?:x[45]|[45]x)\b|\b(?:full|fully|daily|commit\w*|every ?day|each (?:\w+ )?day|every (?:\w+ )?day|always|permanently|(?:all|whole|entire) (?:the )?(?:\w+ )?(?:week|days|time))\b/;
export function onsite(ask: Ask): Answer | null {
  const { plan } = ask;
  const fine = plan.answers.work?.onsite;
  const asked = withoutOffer(ask.ask);
  if (fine === null || fine === undefined || !isOffer(asked)) return null;
  if (!/\b(?:offices?|on ?site|in person|hybrid)\b/.test(asked)) return null;
  let rest = asked;
  const places = placesIn(ask.written);
  for (const word of places.flatMap((place) => place.split(' ')))
    rest = ` ${rest} `.replace(` ${word} `, ' PLACE ').trim();
  if (!saysOnly(rest, ONSITE_WORDS)) return null;
  if (!fine) return yesNo(ask, false, ONSITE_AGAIN);
  if (A_LOT.test(plainWords(ask.whole))) return null;
  // Whether they *can* depends on the city, which only some questions name.
  const { city, region, country } = plan.answers.home ?? {};
  const own = [city, region, country && countryName(country)].map((name) => plainWords(name ?? ''));
  const named = [...places, ...placesIn(ask.context)].flatMap((place) => place.split(' '));
  const isOwn = (word: string) => own.some((name) => name.split(' ').includes(word));
  const near =
    asked.includes('HOMECITY') ||
    named.join(' ').includes(own[0] || 'nowhere') ||
    (named.length + ask.named.length === 0 && !/\b(?:able|can|will)\b/.test(asked));
  const elsewhere =
    !named.every(isOwn) || [...ask.named, ...ask.around].some(({ code }) => code !== country);
  return yesNo(ask, (livesThere(ask) && near && !elsewhere) || null, ONSITE_AGAIN);
}

const TRAVEL_WORDS =
  wordSet(`${READY} travel travelling traveling occasionally occasional sometimes up 10 15
  20 25 30 40 50 60 70 75 80 90 100 time your business work`);
const TRAVEL_AGAIN = wordSet(`${READY} travel travelling traveling`);
export function travel(ask: Ask): Answer | null {
  const fine = ask.plan.answers.work?.travel;
  if (!fine || !/\btravel\w*\b/.test(ask.ask) || !isOffer(ask.ask)) return null;
  // "Travel to work" is the way there every day.
  if (!saysOnly(ask.ask, TRAVEL_WORDS) || /\btravel\w* to (?:your )?work\b/.test(ask.ask))
    return null;
  if (fine === 'none') return yesNo(ask, false, TRAVEL_AGAIN);
  const share = Math.max(0, ...(ask.ask.match(/\b\d+\b/g) ?? []).map(Number));
  return yesNo(ask, share === 0 || (fine === 'often' && share <= 50) ? true : null, TRAVEL_AGAIN);
}

const CONTRACTOR_WORDS = wordSet(
  `${READY} work working independent contractor contract freelance basis`,
);
export function contractor(ask: Ask): Answer | null {
  const fine = ask.plan.answers.work?.contractorOk;
  if (fine === null || fine === undefined || !/\b(?:contractor|freelancer?)\b/.test(ask.ask))
    return null;
  if (!isOffer(ask.ask) || !saysOnly(ask.ask, CONTRACTOR_WORDS)) return null;
  return yesNo(ask, fine, CONTRACTOR_WORDS);
}
