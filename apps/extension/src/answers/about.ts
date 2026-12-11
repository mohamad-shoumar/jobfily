import { questionKey, type AutofillPlan } from '@jobfily/shared';
import type { Answer, Meaning } from '../form/types';
import { decline, isChoice, isDecline, isText, lead, only, text, yesNo } from './options';
import { inAskedFormat } from './terms';
import { core, saysOnly, withoutExamples, wordSet, type Ask } from './wording';

/** What the user said about themselves: the voluntary questions, and a few plain ones. */

type Voluntary = NonNullable<AutofillPlan['answers']['voluntary']>;
type YesNoPrefer = 'yes' | 'no' | 'prefer_not' | null | undefined;

const ASKING = `how what which would best option describes describe identify identity identities consider
  yourself considered being following preferred personal share like if youd`;

const asksAbout = (ask: Ask, meaning: Meaning | null, pattern: RegExp) =>
  (meaning !== null && ask.field.meaning === meaning) || pattern.test(ask.ask);
/** Whether the question is only about this; the site's own name for the field is enough. */
const asksOnly = (ask: Ask, meaning: Meaning | null, words: Set<string>) =>
  (meaning !== null && ask.field.meaning === meaning) || saysOnly(ask.ask, words);

/** An option without what it explains in brackets, except "(Not Hispanic or Latino)". */
const bare = (option: string) =>
  questionKey(withoutExamples(option).replace(/\((?!\s*not hispanic)[^)]*\)/gi, ' '));

const GENDER_WORDS = wordSet(`${ASKING} gender sex geschlecht genre genero`);
const GENDERS: Record<string, RegExp> = {
  woman:
    /^(?:(?:cis(?:gender)? )?(?:woman|female)|woman female|female woman|weiblich|frau|femme|mujer|femenino|vrouw|donna)$/,
  man: /^(?:(?:cis(?:gender)? )?(?:man|male)|man male|male man|mannlich|mann|homme|hombre|masculino|uomo)$/,
  non_binary: /^(?:non ?binary\b.*|divers|non ?binaire|no binario)$/,
};
function gender(ask: Ask, answers: Voluntary): Answer | null {
  const value = answers.gender;
  if (!value || !asksAbout(ask, 'gender', /\b(?:gender|sex|geschlecht)\b/)) return null;
  if (value === 'prefer_not') return decline(ask.options);
  const fits = GENDERS[value];
  if (!fits || !asksOnly(ask, 'gender', GENDER_WORDS)) return null;
  return only(ask.options, (option) => fits.test(bare(option)));
}

const TRANS = /\btrans(?:gender)?\b/;
/** Several questions in one. */
const COMMUNITY = /\b(?:lgbt\w*|queer|communit(?:y|ies))\b/;
const TRANS_WORDS = wordSet(`${ASKING} transgender trans person`);

const ORIENTATION_WORDS = wordSet(`${ASKING} sexual orientation`);
const ORIENTATIONS: Record<string, RegExp> = {
  heterosexual: /^(?:heterosexual|straight)(?: (?:or )?(?:heterosexual|straight))?$/,
  bisexual: /^bisexual$/,
  gay_or_lesbian: /^(?:(?:gay (?:or |and )?lesbian)|(?:lesbian (?:or |and )?gay)|homosexual)$/,
};
function orientation(ask: Ask, answers: Voluntary): Answer | null {
  const value = answers.orientation;
  if (!value || !/\bsexual orientation\b/.test(ask.ask)) return null;
  if (value === 'prefer_not') return decline(ask.options);
  const fits = ORIENTATIONS[value];
  if (!fits || !saysOnly(ask.ask, ORIENTATION_WORDS)) return null;
  const found = only(ask.options, (option) => fits.test(bare(option)));
  if (found || value !== 'gay_or_lesbian') return found;
  const own = answers.gender === 'woman' ? 'lesbian' : answers.gender === 'man' ? 'gay' : null;
  return own ? only(ask.options, (option) => bare(option) === own) : null;
}

const PRONOUN_WORDS =
  wordSet(`${ASKING} pronouns pronoun use team addressing referring refer when other
  with he him his she her hers they them their theirs should`);
const PRONOUNS: Record<string, string> = {
  ...{ he: 'he', him: 'he', his: 'he', she: 'she', her: 'she', hers: 'she' },
  ...{ they: 'they', them: 'they', their: 'they', theirs: 'they' },
};
/** "she/they" → "she they"; null when there is another word. */
function pronounSet(written: string): string | null {
  const words = questionKey(written).split(' ');
  const sets = words.map((word) => PRONOUNS[word]);
  return words.length > 0 && sets.every(Boolean) ? [...new Set(sets)].sort().join(' ') : null;
}
function pronouns(ask: Ask, answers: Voluntary): Answer | null {
  const value = answers.pronouns;
  if (!value || !asksAbout(ask, 'pronouns', /\bpronouns?\b/)) return null;
  if (!asksOnly(ask, 'pronouns', PRONOUN_WORDS)) return null;
  if (isText(ask)) return text(value);
  if (isDecline(value)) return decline(ask.options);
  const own = pronounSet(value);
  return own === null ? null : only(ask.options, (option) => pronounSet(option) === own);
}

const ETHNICITY_WORDS = wordSet(
  `${ASKING} ethnicity ethnicities ies ethnic race races racial background origin`,
);
const ASIAN = /^asian(?: (?:or )?asian american)?$/;
/** The options that fit, the most exact first. */
const ETHNICITIES: Record<string, RegExp[]> = {
  white: [/^(?:white|caucasian)(?: (?:or )?(?:european|caucasian|white))?$/],
  east_asian: [/^east asian$/, ASIAN],
  south_asian: [/^south asian$/, ASIAN],
  southeast_asian: [/^south ?east asian$/, ASIAN],
  black_or_african: [/^black(?: (?:or )?(?:of )?african(?: american| descent)?)?$/],
  hispanic_or_latino: [
    /^(?:hispanic|latin[oaxe])(?: (?:or|and|of|hispanic|latin[oaxe]|spanish|origin))*$/,
  ],
  middle_eastern_or_north_african: [
    /^middle eastern(?: (?:or |and )?north african)?$/,
    /^middle eastern$/,
  ],
  native_hawaiian_or_pacific_islander: [
    /^native hawaiian (?:or |and )?(?:other )?pacific islander$/,
    /^pacific islander$/,
  ],
  american_indian_or_alaska_native: [
    /^(?:american indian|native american)(?: (?:or |and )?alaskan? native)?$/,
    /^indigenous (?:or )?native american$/,
  ],
  two_or_more: [/^(?:two or more(?: races| ethnicities)?|multi ?racial|mixed(?: race)?)$/],
};
const NOT_HISPANIC = / not hispanic or latin[oaxe]$/;
function ethnicity(ask: Ask, answers: Voluntary): Answer | null {
  const { ethnicity: value, hispanicOrLatino: hispanic } = answers;
  if (!value || !asksAbout(ask, 'ethnicity', /\b(?:ethnic\w*|race|racial)\b/)) return null;
  if (value === 'prefer_not') return decline(ask.options);
  if (!asksOnly(ask, 'ethnicity', ETHNICITY_WORDS)) return null;
  const lists = (fits: RegExp) => ask.options.some((option) => fits.test(bare(option)));
  // The form wants one of two that are both true.
  if (
    value !== 'hispanic_or_latino' &&
    hispanic === 'yes' &&
    lists(/\b(?:hispanic|latin[oaxe])$|^(?:hispanic|latin[oaxe])\b/)
  )
    return null;
  for (const fits of ETHNICITIES[value] ?? []) {
    const found = only(ask.options, (option) => {
      const key = bare(option);
      const sure = !NOT_HISPANIC.test(key) || hispanic === 'no';
      return sure && fits.test(key.replace(NOT_HISPANIC, ''));
    });
    if (found) return found;
  }
  return null;
}

const HISPANIC_WORDS = wordSet(
  `${ASKING} hispanic latino latina latinx latine ethnicity origin spanish`,
);
function hispanic(ask: Ask, answers: Voluntary): Answer | null {
  if (!asksAbout(ask, 'hispanic_or_latino', /\b(?:hispanic|latin[oaxe])\b/)) return null;
  const said: YesNoPrefer =
    answers.hispanicOrLatino ?? (answers.ethnicity === 'hispanic_or_latino' ? 'yes' : null);
  if (said === 'prefer_not') return decline(ask.options);
  if (!said || !asksOnly(ask, 'hispanic_or_latino', HISPANIC_WORDS)) return null;
  return (
    yesNo(ask, said === 'yes', HISPANIC_WORDS) ??
    only(ask.options, (option) =>
      (said === 'yes' ? /^hispanic or latin\w+$/ : /^not hispanic or latin\w+$/).test(bare(option)),
    )
  );
}

const VETERAN = /\b(?:veterans?|veteranstatus|armed forces|military)\b/;
const SERVING = /\b(?:active|current|currently|serving|members?|reserves?|spouse)\b/;
function veteran(ask: Ask, answers: Voluntary): Answer | null {
  const said = answers.veteran;
  if (!said || !asksAbout(ask, 'veteran', VETERAN)) return null;
  if (said === 'prefer_not') return decline(ask.options);
  const yes = said === 'yes';
  const asked = ask.field.meaning === 'veteran' ? ask.ask.replace(/\bprotected\b/, '') : ask.ask;
  // Not a veteran may still serve now; a veteran may not be a "protected" one.
  if (!yes && SERVING.test(asked)) return null;
  if (yes && /\bprotected\b/.test(questionKey(`${ask.whole} ${ask.options.join(' ')}`)))
    return null;
  const words =
    wordSet(`${ASKING} veteran veterans status protected armed forces military active member
    the COUNTRY`);
  if (ask.field.meaning !== 'veteran' && !saysOnly(ask.ask, words)) return null;
  return (
    yesNo(ask, yes, words) ??
    only(ask.options, (option) =>
      (yes
        ? /^(?:yes )?i am a veteran$|^veteran$/
        : /^(?:no )?i am not a (?:protected )?veteran$|^not a (?:protected )?veteran$/
      ).test(bare(option)),
    )
  );
}

const DISABILITY = /\b(?:disabilit(?:y|ies)|disabled|behinderung)\b/;
const DISABILITY_WORDS = wordSet(`${ASKING} disability disabilities disabled having person status`);
function disability(ask: Ask, answers: Voluntary): Answer | null {
  const said = answers.disability;
  if (!said || !asksAbout(ask, 'disability', DISABILITY)) return null;
  if (said === 'prefer_not') return decline(ask.options);
  // The official wording: a condition that "substantially limits a major life activity".
  const official = /\bsubstantially limits\b/.test(ask.ask);
  if (said === 'no' && /\b(?:condition|illness)\b/.test(ask.ask) && !official) return null;
  if (!official && !asksOnly(ask, 'disability', DISABILITY_WORDS)) return null;
  if (
    ask.options.some(
      (option) =>
        lead(option) === null && !isDecline(option) && !/self describe/.test(bare(option)),
    )
  )
    return null;
  return only(ask.options, (option) => lead(option) === (said === 'yes'));
}

/** Yes, no or "prefer not to say" to a plain question. */
function plainly(ask: Ask, said: YesNoPrefer, about: RegExp, words: Set<string>): Answer | null {
  if (!said || !about.test(ask.ask)) return null;
  if (said === 'prefer_not') return decline(ask.options);
  return saysOnly(ask.ask, words) ? yesNo(ask, said === 'yes', words) : null;
}

const MARITAL = /^marital status$/;
function marital(ask: Ask, answers: Voluntary): Answer | null {
  const value = answers.maritalStatus;
  const label = core(ask.ask);
  const asked = label === 'married';
  if (!value || (!asked && !MARITAL.test(label))) return null;
  if (value === 'prefer_not') return decline(ask.options);
  if (asked)
    return value === 'civil_partnership' ? null : yesNo(ask, value === 'married', new Set());
  return only(ask.options, (option) => bare(option) === value.replace('_', ' '));
}

const BORN =
  /^(?:date birth|birth date|birthdate|birthday|dob|geburtsdatum|date naissance)(?: (?:dd|mm|yyyy|tt|jjjj)\b.*)?$/;
/** Plain facts, only for the exact question. */
function facts(ask: Ask, answers: Voluntary): Answer | null {
  const label = core(ask.ask);
  const born = answers.dateOfBirth;
  if (born && BORN.test(label)) {
    if (ask.field.kind === 'date') return { kind: 'date', date: born };
    if (!isText(ask)) return null;
    const [year = 0, month = 1, day = 1] = born.split('-').map(Number);
    const long = new Date(year, month - 1, day).toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
    const numeric = /\b(?:dd|mm|yyyy|tt|jjjj)\b/i.test(ask.whole);
    return text(numeric ? inAskedFormat(ask.whole, born) : long);
  }
  if (!isText(ask) && ask.field.kind !== 'number') return null;
  if (
    /^(?:number dependants|number dependents|how many (?:dependants|dependents)(?: have)?)$/.test(
      label,
    )
  )
    return text(answers.dependants?.toString());
  if (!isText(ask)) return null;
  if (/^(?:religion|religious belief)$/.test(label)) return text(answers.religion);
  if (/^place birth$/.test(label)) return text(answers.placeOfBirth);
  return null;
}

export function voluntary(ask: Ask): Answer | null {
  const answers = ask.plan.answers.voluntary;
  if (!answers || COMMUNITY.test(ask.ask)) return null;
  // "Do you identify as trans or gender diverse?" is not the question about gender.
  if (TRANS.test(ask.ask)) return plainly(ask, answers.transgender, TRANS, TRANS_WORDS);
  if (/\bneurodiver\w+\b/.test(ask.ask))
    return plainly(
      ask,
      answers.neurodivergent,
      /./,
      wordSet(`${ASKING} neurodivergent neurodiverse`),
    );
  const found = [
    gender,
    orientation,
    pronouns,
    ethnicity,
    hispanic,
    veteran,
    disability,
    marital,
    facts,
  ]
    .map((topic) => topic(ask, answers))
    .filter((answer) => answer !== null);
  return found.length === 1 ? found[0]! : null;
}

const AGE_WORDS = wordSet('over under at least age 18 eighteen years old older above legally');
export function adult(ask: Ask): Answer | null {
  const over18 = ask.plan.answers.background?.over18;
  if (over18 === null || over18 === undefined) return null;
  if (!/\b(?:18|eighteen)\b/.test(ask.ask) || !/\b(?:age|old|older|over|under)\b/.test(ask.ask))
    return null;
  if (!saysOnly(ask.ask, AGE_WORDS)) return null;
  return yesNo(ask, /\bunder\b/.test(ask.ask) ? !over18 : over18, AGE_WORDS);
}

const CLEARANCE_WORDS =
  wordSet(`security clearance hold active ts sci top secret ci fs poly polygraph
  government level valid current currently possess any existing`);
/** Which clearance is not known, so "yes" only answers the plain question. */
export function clearance(ask: Ask): Answer | null {
  const holds = ask.plan.answers.background?.clearance;
  if (holds === null || holds === undefined || !/\bclearance\b/.test(ask.ask)) return null;
  if (!saysOnly(ask.ask, CLEARANCE_WORDS)) return null;
  const level = /^(?:(?:current|security) )*clearance level$/.test(core(ask.ask));
  if (level && !holds)
    return isText(ask)
      ? text('None')
      : only(ask.options, (option) => /^(?:no (?:security )?clearance|none)$/.test(bare(option)));
  const plainly = /^do (?:hold|have|possess) security clearance$/.test(
    `do ${core(ask.ask)}`.replace(/ (?:any|current) /, ' '),
  );
  return yesNo(ask, holds ? (plainly ? true : null) : level ? null : false, CLEARANCE_WORDS);
}

const ADJUSTMENT_WORDS =
  wordSet(`need require any accommodation accommodations adjustment adjustments
  reasonable interview interviews interviewing application hiring recruitment process there provide make
  more accessible during lets talk before begins special`);
export function adjustments(ask: Ask): Answer | null {
  const said = ask.plan.answers.background?.adjustments;
  if (!said || !/\b(?:accommodations?|adjustments?)\b/.test(ask.ask)) return null;
  if (!/\b(?:interview\w*|application|hiring|recruitment)\b/.test(ask.ask)) return null;
  if (!isChoice(ask) && said !== 'no') return null;
  return plainly(ask, said, /./, ADJUSTMENT_WORDS);
}
