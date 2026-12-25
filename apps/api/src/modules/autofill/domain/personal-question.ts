import { type FormQuestion, plainWords, withoutInvisible } from '@jobfily/shared';

/**
 * What a form asks for equal-opportunity statistics, or that the law protects: gender, ethnicity,
 * disability, age, religion, family and the like. Matched on plainWords, so without case,
 * accents or punctuation; a few of the same words in German, French, Spanish and Portuguese.
 */
const ABOUT_PERSON = [
  /\b(?:gender|pronouns?|transgender|sex|lgbtq?\w*)\b|\bsexual (?:orientation|identity)\b/,
  /\brace\b(?! conditions?\b)|\bethnic|\bhispanic\b|\blatin[oax]\b|\bnational(?:ity|ities| origin)\b/,
  /\bdisab(?:led|ility|ilities)\b|\b(?:health|chronic|long term) condition\b|\bneurodi/,
  /\bveterans?\b|\bmilitary\b|\barmed forces\b/,
  /^(?:your )?age\b|\byour age\b|\bage (?:group|range|band|bracket)\b|\bhow old are you\b/,
  /\b(?:date|year|place|country) of birth\b|\bbirth ?(?:date|day)\b|\bwere you born\b/,
  /\bmarital\b|\bmarried\b|\bpregnan|\breligio|\bsocio ?economic\b/,
  /\bcaregiver\b|\b(?:caring|childcare|family) responsibilit/,
  /\bgeschlecht\b|\bschwerbehindert|\bschwerbehinderung\b|\bgeburtsdatum\b|\bfamilienstand\b/,
  /\bsexe\b|\bhandicap\b|\bdate de naissance\b|\betat civil\b/,
  /\bgenero\b|\bdiscapacidad\b|\bdeficiencia\b|\bfecha de nacimiento\b|\bdata de nascimento\b/,
];

/** An option that lets someone not answer: only personal questions offer it. */
const MAY_NOT_SAY =
  /\b(?:prefer|rather|choose|wish|want) not to\b|\b(?:do not|dont) (?:wish|want|like) to (?:say|answer|specify|disclose|share|state|identify|self)\b|\bdecline to (?:self|say|answer|specify|disclose|share|state|identify)\b/;

const words = (text: string) =>
  plainWords(withoutInvisible(text).replace(/([a-z])([A-Z])/g, '$1 $2'));

/** Whether a form's question is about who the user is, so only the user may answer it. */
export function asksAboutPerson({
  question,
  options,
}: Pick<FormQuestion, 'question' | 'options'>): boolean {
  const asked = words(question);
  return (
    ABOUT_PERSON.some((pattern) => pattern.test(asked)) ||
    options.some((option) => MAY_NOT_SAY.test(words(option)))
  );
}
