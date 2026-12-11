import { questionKey, type AutofillPlan } from '@jobfily/shared';
import type { Answer } from '../form/types';
import { currencyOf } from './countries';
import { bandOf, isText, only, text, yesNo, type Band } from './options';
import { core, saysOnly, withoutOffer, wordSet, type Ask } from './wording';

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
  const same = sameCurrency(written, currency, ask.plan);
  if (!amount || (stated !== null && stated !== period) || same === false) return null;
  if (isText(ask)) return text(`${amount} ${currency} ${PER[languageOf(ask.ask)][period]}`);
  // A bare figure is read per year, in the job's own currency.
  const understood = (stated ?? 'year') === period && (same ?? jobPaysIn(currency, ask.plan));
  if (!understood) return null;
  if (ask.field.kind === 'number') return text(String(amount));
  if (ask.field.kind !== 'choice') return null;
  return only(ask.options, (option) => {
    const band = bandOf(option);
    return band !== null && band.low <= amount && amount <= band.high;
  });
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
const NO_NOTICE: Record<Language, string> = {
  en: 'None, I can start immediately',
  de: 'Keine, ich kann sofort anfangen',
  fr: 'Aucun, je peux commencer immédiatement',
  es: 'Ninguno, puedo empezar de inmediato',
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
  /^(?:(?:preferred|desired|target|possible|earliest|expected|intended|available|ideal|fruhest\w*|fruhstmoglich\w*|gewunscht\w*) )*(?:start date|starting date|availability|start|date available|date available to start|eintritts(?:datum|termin)|startdatum|disponibilite|date de debut|fecha de inicio)(?: (?:role|new role))?$/;
const DATE_FORMAT = / (?:(?:dd|tt|jj|mm|yyyy|jjjj|aaaa)(?: |$)){3}$/;
const START_QUESTION =
  /\b(?:when|by when|how soon|earliest|availability to|in how many (?:days|weeks|months)|ab wann)\b/;
const WHEN_WORDS =
  wordSet(`notice period availability available avaliable able start starting join joining begin date
  when how soon much long many days weeks months what if successful new earliest possible preferred
  desired target expected details detail most likely current currently any give serve required
  need use format dd mm yyyy kundigungsfrist preavis preaviso opzegtermijn fruhstmoglicher fruhestmoglicher
  fruhestes eintrittsdatum eintrittstermin startdatum verfugbarkeit ab wann disponibilite de debut fecha
  inicio tt jjjj aaaa ideally be`);

/** The first working day after the notice, as if the offer came today. */
function firstDay(today: Date, [days, months]: [number, number]): string {
  const lastOfMonth = new Date(today.getFullYear(), today.getMonth() + months + 1, 0).getDate();
  const day = Math.min(today.getDate(), lastOfMonth) + days;
  const date = new Date(today.getFullYear(), today.getMonth() + months, day);
  while (date.getDay() === 0 || date.getDay() === 6) date.setDate(date.getDate() + 1);
  return isoDate(date);
}
const two = (value: number) => String(value).padStart(2, '0');
const isoDate = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** A day written in the order of digits the question asks for; null when it asks for none. */
export function inAskedFormat(question: string, iso: string): string | null {
  const [year = '', month = '', day = ''] = iso.split('-');
  const format = question.match(
    /\b(?:(?:DD|TT|JJ)([./-])MM\1(?:YYYY|JJJJ|AAAA)|MM([./-])DD\2YYYY|YYYY([./-])MM\3DD)\b/i,
  );
  if (!format) return null;
  if (format[1]) return [day, month, year].join(format[1]);
  if (format[2]) return [month, day, year].join(format[2]);
  return [year, month, day].join(format[3]);
}

const UNITS = { day: 1, week: 7, month: 30 };
/** The days an option of a notice period stands for. */
function daysOf(option: string): Band | null {
  if (/\b(?:immediate(?:ly)?|now|right away|asap|sofort|none|no notice)\b/i.test(option))
    return { low: 0, high: 0 };
  const unit = option.match(/\b(day|week|month|tag|woche|monat)/i)?.[1]?.toLowerCase();
  const band = bandOf(option);
  if (!unit || !band || (option.match(/\b(?:days?|weeks?|months?)\b/gi) ?? []).length > 1)
    return null;
  const length = { ...UNITS, tag: 1, woche: 7, monat: 30 }[unit] ?? 0;
  const low = band.low * length;
  // "Less than 1 month" stops short of "4 weeks".
  return {
    low,
    high:
      Number.isInteger(band.high) || band.high === Infinity
        ? band.high * length
        : band.high * length - 2,
  };
}

/**
 * The option a notice falls in. Of "within 1 month" and "within 3 months" it is the shorter; "three
 * months or more" needs an option as open as that.
 */
function noticeOption(options: string[], { low, high }: Band): Answer | null {
  const fitting = options.flatMap((option) => {
    const band = daysOf(option);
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

export function start(ask: Ask): Answer | null {
  const notice = ask.plan.answers.work?.noticePeriod;
  const asked = withoutOffer(ask.ask).replace(/ (?:with|to|for) your current employer\b/, '');
  const aboutNotice = NOTICE_ASKED.test(questionKey(ask.whole));
  const aboutStart =
    START_LABEL.test(core(asked).replace(DATE_FORMAT, '')) ||
    (START_ASKED.test(asked) && START_QUESTION.test(asked));
  if (!notice || (!aboutNotice && !aboutStart) || !saysOnly(asked, WHEN_WORDS)) return null;
  const { days, length, wait } = NOTICE[notice];
  const language = languageOf(asked);
  const date = wait ? firstDay(ask.today, wait) : null;
  if (ask.field.kind === 'date') return date && aboutStart ? { kind: 'date', date } : null;
  if (ask.field.kind === 'choice' || ask.field.kind === 'multi_choice')
    return noticeOption(ask.options, days);
  const unit = asked.match(/\bhow many (day|week|month)s\b|\b(day|week|month)s\b/);
  if (unit) {
    const size = UNITS[(unit[1] ?? unit[2]) as keyof typeof UNITS];
    const middle = notice === 'one_month' ? 30 : notice === 'two_months' ? 60 : days.low;
    return wait && middle % size === 0 ? text(String(middle / size)) : null;
  }
  if (!isText(ask)) return null;
  if (/\b(?:dd|tt|mm)\b/i.test(ask.whole)) {
    const formatted = date && aboutStart ? inAskedFormat(ask.whole, date) : null;
    return text(formatted);
  }
  if (/\byyyy\b/i.test(ask.whole)) return null;
  if (aboutNotice) return text(notice === 'now' ? NO_NOTICE[language] : length[language]);
  return text(
    notice === 'now' ? AT_ONCE[language] : `${length[language]} ${AFTER_OFFER[language]}`,
  );
}

// Where

const READY = `able willing open ok okay happy comfortable prepared interested considering consider`;
const IS_READY = new RegExp(`\\b(?:${READY.replace(/ /g, '|')})\\b`);
/** "Would you ...?", "Are you happy to ...?": not "Do you ...?", which asks what they do today. */
const isOffer = (asked: string) =>
  /^(?:would|will|can|could) you\b/.test(asked) ||
  (/^(?:are you|willing|able|open)\b/.test(asked) && IS_READY.test(asked));
/** Whether every word is a name, or a word places are called by: "Greater Seattle Area". */
const isPlace = (words: string, ask: Ask) =>
  words.split(' ').every(
    (word) =>
      /^(?:COUNTRY|HOMECITY|EUROPE|area|city|bay|region|and|or|the)$/.test(word) ||
      // A word with "+" or "#" is no place.
      (/^[\p{L}\d]+$/u.test(word) &&
        new RegExp(`(?<!\\p{L})${word}(?!\\p{L})`, 'iu').exec(ask.written)?.[0].match(/^\p{Lu}/u)),
  );

/** Where the user lives is in a country of the job. */
const livesThere = ({ plan }: Ask) => {
  const country = plan.answers.home?.country;
  return country ? plan.job.countries.includes(country) : null;
};

const RELOCATE_WORDS =
  wordSet(`${READY} relocate relocating relocation moving move currently located based
  live living in COUNTRY HOMECITY work office`);
export function relocate(ask: Ask): Answer | null {
  const asked = withoutOffer(ask.ask);
  const ready = ask.plan.answers.work?.relocate;
  if (ready === null || ready === undefined || !/\brelocat\w+\b/.test(asked) || !isOffer(asked))
    return null;
  const destination = asked
    .match(/\brelocat\w+ to (?:the )?(.+)$/)?.[1]
    ?.replace(/ (?:for|if) .*$/, '');
  const around = destination ? asked.replace(destination, ' ') : asked;
  const known = !destination || isPlace(destination, ask);
  if (!known || /\bnot\b/.test(asked) || !saysOnly(around.replace(/\s+/g, ' '), RELOCATE_WORDS))
    return null;
  if (ready) return yesNo(ask, true, RELOCATE_WORDS);
  // "No" is wrong for someone who lives there already.
  const mayLiveThere = /\b(?:located|based|live|living)\b/.test(around);
  const farAway = !destination || (livesThere(ask) === false && !destination.includes('HOMECITY'));
  return yesNo(ask, farAway && !mayLiveThere ? false : null, RELOCATE_WORDS);
}

const ONSITE_WORDS =
  wordSet(`${READY} commit commute commuting work working come coming go going into office
  offices onsite site person hybrid basis model environment setup schedule arrangement based days day week
  times time x2 x3 per every each 1 2 3 4 5 one two three four five full once twice least PLACE HOMECITY
  COUNTRY currently required`);
const PLACE =
  /\b(?:in|from|at|our|the|to)\s+((?:\p{Lu}[\p{L}.']+)(?:(?:,\s+|\s|-)\p{Lu}[\p{L}.']+)*)/gu;
export function onsite(ask: Ask): Answer | null {
  const { onsite: fine, relocate: moves } = ask.plan.answers.work ?? {};
  const asked = withoutOffer(ask.ask);
  if (fine === null || fine === undefined || !isOffer(asked)) return null;
  if (!/\b(?:offices?|on ?site|in person|hybrid)\b/.test(asked)) return null;
  let place = '';
  let rest = asked;
  for (const [, named = ''] of ask.written.matchAll(PLACE)) {
    const key = ask.ask.split(' ');
    const words = named
      .toLowerCase()
      .split(/[^\p{L}]+/u)
      .filter((word) => key.includes(word));
    if (words.length === 0) continue;
    place += ` ${words.join(' ')}`;
    for (const word of words) rest = ` ${rest} `.replace(` ${word} `, ' PLACE ').trim();
  }
  if (!saysOnly(rest, ONSITE_WORDS)) return null;
  if (!fine) return yesNo(ask, false, ONSITE_WORDS);
  // Whether they *can* depends on the city, which only some questions name.
  const anywhere = place === '' && ask.named.length === 0 && !/\b(?:able|can|will)\b/.test(asked);
  const near = livesThere(ask) && (asked.includes('HOMECITY') || anywhere);
  return yesNo(ask, moves || near ? true : null, ONSITE_WORDS);
}

const TRAVEL_WORDS =
  wordSet(`${READY} travel travelling traveling occasionally occasional sometimes up 10 15
  20 25 30 40 50 60 70 75 80 90 100 time your business work`);
export function travel(ask: Ask): Answer | null {
  const fine = ask.plan.answers.work?.travel;
  if (!fine || !/\btravel\w*\b/.test(ask.ask) || !isOffer(ask.ask)) return null;
  if (!saysOnly(ask.ask, TRAVEL_WORDS)) return null;
  if (fine === 'none') return yesNo(ask, false, TRAVEL_WORDS);
  const share = Number(ask.ask.match(/\b(\d+)\b/)?.[1] ?? 0);
  return yesNo(ask, share === 0 || (fine === 'often' && share <= 50) ? true : null, TRAVEL_WORDS);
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
