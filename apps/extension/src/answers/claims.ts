import { inEU, nationalitiesIn, nearEU, type Named } from './countries';
import { wordSet } from './wording';

/**
 * What a question or an option says about the right to work, read word by word. Words that stand for
 * one thing become a sign in capitals ("require", "needing" → NEED), words that add nothing are
 * dropped, and the signs are put together into claims. A word left over may change what is claimed.
 */

/** What is so in the countries asked about; null where the user has not said. */
export interface Standing {
  countries: string[];
  passports: string[];
  authorized: boolean | null;
  /** Needs a visa sponsored there, now or later. */
  sponsor: boolean | null;
  citizen: boolean | null;
  /** May work there by passport alone: also an EU citizen in the EU. */
  free: boolean | null;
}

export type Truth = boolean | null;
export const not = (truth: Truth): Truth => (truth === null ? null : !truth);
const all = (truths: Truth[]): Truth =>
  truths.includes(false) ? false : truths.includes(null) ? null : true;
const any = (truths: Truth[]): Truth => not(all(truths.map(not)));

export interface Claim {
  about: 'allowed' | 'needs' | 'sponsored' | 'holds' | 'person';
  /** The signs of what it is about: "CITIZEN:US OR RESIDENT". */
  what: string;
  not: boolean;
  is: (there: Standing) => Truth;
}
export interface Reading {
  claims: Claim[];
  /** What stands between two claims: a question with "and" or "or" asks two things. */
  joined: 'AND' | 'OR' | null;
  /** A word is not understood, so a claim may mean less than it seems to. */
  unsure: boolean;
  /** The signs do not fit together: nothing follows, not even that a claim is false. */
  lost: boolean;
  /** About working anywhere in the EU, where a permit for one country is not enough. */
  wholeEU: boolean;
}

// Signs

const VISA = '(?:visas?|visum|visado|permits?|arbeitserlaubnis)';
const WORK = '(?:work(?:ing)?|employment)';
const WORK_VISA = `(?:${WORK} |residence )?${VISA}`;
const LEGALLY = '(?:(?:legally|lawfully|currently) )?';
/** What a visa is sponsored for, which changes nothing in a question. */
const PURPOSE = `(?: (?:an?|my|your|the|for|of|from|to|in order|within|any|employers?|${WORK}|authori[sz]ation|right|status|immigration|case|petition|obtain|extend|renew|continue|maintain|transfer|employ|you|${VISA}|or(?= (?:obtain|extend|renew|transfer|maintain))|(?<=sponsor (?:an? |your )?visa )or(?= (?:a )?(?:${WORK} )?permit))(?= |$))*`;
/** "the country where this job is based": which one is worked out from the whole question. */
const PLACE = `(?:country|location|land)(?: (?:of|where|in|which|that|you|your|this|the|is|are|will|would|be|currently|current|job|role|position|posting|advertised|employed|hired|based|located|live|living|reside|residing|residence|apply|applying|applied|to|for|from|offer|outlined|hiring|${WORK}|dem|du|dich|sie|sich|zu|arbeiten|bewirbst|bewerben)(?= |$))*`;

const SIGNS = (
  [
    [PLACE, ''],
    // American Samoans: a status of its own, and no way to say "not a citizen".
    ['non (?:AT_\\w\\w )?citizens? (?:AT_\\w\\w )?nationals?', 'NATIONAL_ONLY'],
    // Who holds one needs it no more.
    [`(?:employer |company )?(?:un)?sponsored ${WORK_VISA}`, 'PERMIT'],
    [
      '(?:now|present|currently)(?: and)? (?:or|and)(?: (?:will|would|do) you)?(?: (?:ever|later)|(?: in| at any (?:time|point) in)?(?: the)? future)',
      'ANYTIME',
    ],
    [
      'or (?:will|would) you(?: (?:require|need) (?:it|one|sponsorship))? in (?:the )?future',
      'ANYTIME',
    ],
    ['(?:present|current) employer(?: only)?', 'ONE_EMPLOYER'],
    ['(?:at any (?:time|point) )?(?:in (?:the )?)?future|later|ever', 'FUTURE'],
    [
      'right now|now|currently|current|presently|present|at present|today|to (?:start|begin)(?: the job| work(?:ing)?)?',
      'NOW',
    ],
    ['(?:lawful |legal )?permanent residen(?:t|cy|ce)(?: status)?|green card', 'RESIDENT'],
    [
      '(?:pre )?settled status|indefinite leave to remain|ilr|h ?1 ?b|h4|l[12]|o ?1|e3|f1|tn1?|opt|cpt|ead|stamp \\d\\w?|blue card|skilled worker|refugee|asylee|student(?= visa)',
      'PERMIT',
    ],
    ['residen(?:ce|ts?)(?= (?:permit|visa))', ''],
    [
      `(?:(?:${VISA}|${WORK}|immigration|employer|company|COMPANY) )*(?:sponsor(?:ship|ed|ing)?|parrainage)(?= |$)${PURPOSE}`,
      'SPONSOR',
    ],
    [
      '(?:(?:for|at|with|by|in) )?any (?:employer|company|organi[sz]ation|firm|business|job|role|position|industry)',
      'ANY_EMPLOYER',
    ],
    ['without (?:any )?restrictions?', 'UNRESTRICTED'],
    [`can(?:no|)t ${LEGALLY}work|unable to ${LEGALLY}work`, 'NOT ALLOWED'],
    [
      `(?:right|permission|authori[sz]ation) to ${LEGALLY}work|${WORK} (?:authori[sz]ation|rights?|permission)|permiso para trabajar`,
      'RIGHT',
    ],
    [
      `(?:authori[sz]ed|eligible|entitled|allowed|permitted) to ${LEGALLY}work|(?:can(?: you| i)? |able to )?(?:legally|lawfully) (?:able to )?work|work authori[sz]ed|authori[sz]ed|berechtigt|autorise(?: e)? a travailler`,
      'ALLOWED',
    ],
    ['can(?: you| i)? work|able to work', 'ABLE'],
    [`(?:${WORK} )?${VISA}`, 'VISA'],
    [
      'needs?|needed|needing|requires?|required|requiring|requesting|brauch(?:en|st|e)|benotig(?:en|st|e)|besoin|necesitas?',
      'NEED',
    ],
    [
      '(?:do|does|will|would|am|im|is|are) not|dont|doesnt|wont|wouldnt|not|non|no|never|without',
      'NOT',
    ],
    ['citizens?|citizenship|nationals?', 'CITIZEN'],
    ['passport', 'PASSPORT'],
    ['and|but', 'AND'],
    ['or', 'OR'],
  ] as const
).map(([words, sign]) => [new RegExp(`(?<= |^)(?:${words})(?= |$)`, 'g'), sign] as const);

const ADDS_NOTHING = wordSet(`a an the of to in for at on is are am im be do does you your i id ill
  ive my me we us our this that it its there here have has hold holding holder will would who with by from
  as any etc either legal legally lawful lawfully valid active status please confirm because work working
  working employment employ within job role position state member company COMPANY
  bist du sie sind ich habe haben hast eine ein einen gultige dem zu arbeiten um der die das fur
  avez vous etes un dun dune pour travailler au en tiene tienes para trabajar`);

/** What is not so yet, or no longer: "eligible for a visa", "my permit has expired". */
const HEDGE =
  /\b(?:will be (?:able|allowed|authori[sz]ed|eligible|entitled)|eligible for|appl(?:y|ied|ying) for|pending|process|await\w*|waiting|expect\w*|expir\w+|soon|until|unless|except|could|might|may|lack\w*)\b/;

// Claims

/** The user's passports against those named; "EU" is any of the EU's. */
function citizenOf(of: string[], { passports, citizen }: Standing): Truth {
  if (of.length === 0) return citizen;
  if (passports.length === 0) return null;
  if (of.some((country) => (country === 'EU' ? passports.some(inEU) : passports.includes(country))))
    return true;
  // "The EEA" and "the EU" are often mixed up, and their rights shared.
  return of.includes('EU') && passports.some(nearEU) ? null : false;
}

function residentIn(of: string[], there: Standing): Truth {
  if (of.some((country) => !there.countries.includes(country))) return null;
  // Whoever is one may work there, and needs nobody to sponsor them.
  return there.citizen || there.authorized === false || there.sponsor ? false : null;
}

/** "CITIZEN:GB,IE OR RESIDENT": one of these people. */
function person(signs: string, there: Standing): Truth {
  const who = signs.split(' ').flatMap((sign) => {
    const [kind = '', of = ''] = sign.split(':');
    return kind === 'OR' ? [] : [{ kind, of: of === '' ? [] : of.split(',') }];
  });
  const named = who.flatMap(({ of }) => of);
  return any(
    who.map(({ kind, of }) => {
      if (kind === 'RESIDENT') return residentIn(named, there);
      if (kind === 'NATIONAL_ONLY') return there.passports.length === 0 ? null : false;
      const citizen = citizenOf(of, there);
      if (kind === 'PASSPORT' && of.length === 0) return null;
      // A citizen need not have a passport.
      return citizen && kind === 'PASSPORT' ? null : citizen;
    }),
  );
}

function needs(things: string, when: string, there: Standing): Truth {
  const { authorized, sponsor, free } = there;
  const need = any(
    things.split(' ').map((thing) => {
      if (thing === 'OR') return false;
      if (thing === 'SPONSOR') return sponsor;
      if (free) return false;
      if (thing === 'RIGHT') return authorized === false ? true : null;
      // Someone may be there on a visa of their own: only a passport surely needs none.
      return sponsor ? true : null;
    }),
  );
  // "An H-1B": which visa it would be, they did not say.
  if (need && things.includes('PERMIT')) return null;
  // The user told us "now or later", not which.
  return need && when === 'NOW' && authorized !== false ? null : need;
}

/** A visa or permit: they told us whether they may work there, not by what. */
const holds = ({ authorized, free }: Standing): Truth =>
  free || authorized === false ? false : null;

function allowed(how: string, when: string, { authorized, sponsor, free }: Standing): Truth {
  const lasting = authorized && sponsor === false ? true : null;
  if (when === 'FUTURE') return lasting;
  if (authorized === false) return false;
  if (how === 'ONE_EMPLOYER') return lasting ? false : null;
  if (how === 'UNRESTRICTED') return free ? authorized : null;
  return how === 'ANY_EMPLOYER' || when === 'ANYTIME' ? lasting : authorized;
}

const WHEN = '(?:NOW|FUTURE|ANYTIME)';
const THING = '(?:SPONSOR|RIGHT|VISA|PERMIT)';
const PERSON = '(?:CITIZEN|PASSPORT|RESIDENT|NATIONAL_ONLY)\\S*';
const several = (one: string) => `(?<what>${one}(?:(?: OR)? ${one})*)`;
type Is = (what: string, when: string, there: Standing) => Truth;
/** The claims the signs can make, tried in this order. */
const CLAIMS = (
  [
    [
      'needs',
      `(?:(?<a>${WHEN}) )?NEED(?: OR(?: ${WHEN})? NEED)?(?: (?<b>${WHEN}))? ${several(THING)}(?: (?<c>${WHEN}))?`,
      needs,
    ],
    // "Sponsorship required", and not "a visa holder who needs sponsorship".
    [
      'needs',
      `${several(THING)}(?: (?<a>${WHEN}))? (?<no>NOT )?NEED(?: (?<b>${WHEN}))?(?!(?: ${WHEN})? ${THING})`,
      needs,
    ],
    ['sponsored', 'SPONSOR', (_, __, { sponsor }) => sponsor],
    ['holds', `(?:NOW )?${several('(?:VISA|PERMIT)')}`, (_, __, there) => holds(there)],
    [
      'allowed',
      `(?:(?<a>${WHEN}) )?(?:ALLOWED|RIGHT|ABLE(?= (?:ANY_EMPLOYER )?NOT ))(?: (?<b>${WHEN}))?(?: (?<what>ANY_EMPLOYER|ONE_EMPLOYER|UNRESTRICTED))?(?: (?<c>${WHEN}))?`,
      allowed,
    ],
    ['allowed', '(?<what>ANY_EMPLOYER|ONE_EMPLOYER|UNRESTRICTED)', allowed],
    ['person', `(?:NOW )?${several(PERSON)}`, (what, _, there) => person(what, there)],
  ] as [Claim['about'], string, Is][]
).map(([about, signs, is]) => ({ about, signs: new RegExp(`^${signs}(?= |$)`), is }));

const DENIED = new RegExp(`^(?:NOW )?(?<what>${PERSON}(?: OR ${PERSON})*)(?= |$)`);

/** The claim at the start of the signs, and the signs after it. */
function firstClaim(signs: string): { claim: Claim; rest: string } | null {
  const negated = signs.startsWith('NOT ');
  const from = negated ? signs.slice(4) : signs;
  for (const { about, signs: pattern, is } of CLAIMS) {
    // "Not a citizen, permanent resident" denies the first only; "not a citizen or resident" both.
    const found = from.match(negated && about === 'person' ? DENIED : pattern);
    if (!found) continue;
    const { what = '', a, b, c, no } = found.groups ?? {};
    const when = [a, b, c].includes('ANYTIME') ? 'ANYTIME' : (a ?? b ?? c ?? '');
    const isNot = negated !== Boolean(no);
    const claim = (there: Standing) => is(what, when, there);
    return {
      claim: { about, what, not: isNot, is: isNot ? (there) => not(claim(there)) : claim },
      rest: from.slice(found[0].length).trim(),
    };
  }
  return null;
}

/** "AT_GB OR AT_IE CITIZEN" and "CITIZEN AT_GB" → "CITIZEN:GB,IE", "CITIZEN:GB". */
const joinNations = (signs: string) =>
  signs
    .replace(
      /((?:AT_\w\w (?:OR )?)+)(CITIZEN|PASSPORT)/g,
      (_, nations: string, who: string) =>
        `${who}:${[...nations.matchAll(/AT_(\w\w)/g)].map(([, code]) => code).join(',')}`,
    )
    .replace(/\bCITIZEN AT_(\w\w)/g, 'CITIZEN:$1')
    // "in the US and Germany" joins two places, not two claims.
    .replace(/(?<!\S)(AT_\w\w) (?:AND|OR) (?=AT_)/g, '$1 ');

/** Reads a text in the plain form, and the countries it names, as said about `countries`. */
export function read(text: string, named: Named[], countries: string[]): Reading {
  const codes = named.map(({ code }) => code);
  let signs = nationalitiesIn(text)
    .replace(/\bCOUNTRY\b/g, () => `AT_${codes.shift()}`)
    .replace(/\bEUROPE\b/g, 'AT_EU')
    // Also someone with a green card.
    .replace(/\bAT_US person\b/, 'AT_US citizen or permanent resident');
  // "I have a visa, but will require support."
  if (/\b(?:visa|immigration)\b/.test(signs)) signs = signs.replace(/\bsupport\b/g, 'sponsorship');
  for (const [words, sign] of SIGNS) signs = signs.replace(words, sign);
  const kept = signs.split(' ').filter((word) => word !== '' && !ADDS_NOTHING.has(word));

  const isUS = countries.length === 1 && countries[0] === 'US';
  const reading: Reading = {
    ...{ claims: [], joined: null, unsure: false, wholeEU: false },
    // Only the US has green cards.
    lost: HEDGE.test(text) || (/\bgreen card\b/.test(text) && !isUS),
  };
  const isHere = (place: string) =>
    place === 'AT_EU' ? countries.every(inEU) : countries.includes(place.slice(3));
  const known = joinNations(kept.join(' '))
    .split(' ')
    .filter((word) => {
      const place = word.startsWith('AT_');
      const sign = /^[A-Z]/.test(word);
      if (word !== '' && (place ? !isHere(word) : !sign)) reading.unsure = true;
      return sign && !place;
    });
  let left = known.join(' ').replace(/\bNOW NOT\b/g, 'NOT NOW');
  while (left !== '' && !reading.lost) {
    const join = left.match(/^(AND|OR)(?: |$)/);
    if (join) {
      // Something else is joined on, or a mix of both.
      if (left === join[1] || (reading.joined && reading.joined !== join[1])) reading.lost = true;
      if (reading.claims.length > 0) reading.joined = join[1] as 'AND' | 'OR';
      left = left.slice(join[0].length);
      continue;
    }
    const found = firstClaim(left);
    // "Not allowed to work without a visa" says neither.
    if (!found || (found.claim.not && reading.claims.some((one) => one.not && !reading.joined))) {
      reading.lost = true;
      break;
    }
    reading.claims.push(found.claim);
    left = found.rest;
  }
  reading.wholeEU =
    /\bEUROPE\b/.test(text) && reading.claims.every(({ about }) => about !== 'person');
  return reading;
}

/**
 * Whether all a text claims is so; null when it is not sure. With a word that was not understood it
 * never is: "a visa which gives ..." is still false for who has none, but "no sponsorship for a year"
 * may be so for who needs it later.
 */
export function isSo(reading: Reading, there: Standing): Truth {
  if (reading.lost || reading.claims.length === 0) return null;
  const truths = reading.claims.map((claim) => {
    const truth = claim.is(there);
    return reading.unsure && claim.not && truth === false ? null : truth;
  });
  const so = reading.joined === 'OR' ? any(truths) : all(truths);
  if (reading.wholeEU && there.authorized && !there.free) return null;
  return reading.unsure && so ? null : so;
}
