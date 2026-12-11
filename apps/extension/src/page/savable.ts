import { questionKey } from '@jobfily/shared';
import type { Field, Meaning } from '../form/types';

/** Answers that are never offered for saving, whatever the user typed. */

/** Voluntary self-identification: saved only where the user gives it on purpose, their profile. */
const VOLUNTARY_MEANINGS = new Set<Meaning>([
  'pronouns',
  'gender',
  'ethnicity',
  'hispanic_or_latino',
  'veteran',
  'disability',
]);
const VOLUNTARY =
  /\b(?:gender|sex|pronouns?|transgender|sexual|orientation|lgbt\w*|race(?! condition)|racial|ethnic\w*|hispanic|latin[oax]|veterans?|military|disabilit\w*|disabled|neurodiver\w*|religio\w*|faith|belief|marital|birth|birthday|born|age|national origin|dependants?|dependents?|children|pregnan\w*)\b/;
const VOLUNTARY_SECTION =
  /\b(?:voluntary|self identif\w*|equal (?:employment )?opportunit\w*|eeoc?|diversity|demographics?|inclusion|ofccp)\b/;

/** Secrets, codes and numbers that identify a person or an account. */
const SECRET =
  /\b(?:password|passcode|pin|otp|captcha|(?:verification|security|confirmation|one time|access|login|auth\w*) code|code (?:we )?(?:sent|emailed)|social security|ssn|national insurance|passport (?:number|no)|(?:national|government) id|(?:tax|identity|id) (?:number|no)|iban|bank account|card number)\b/;

/** Agreeing, and signing: for the user, each time. */
const CONSENT =
  /\b(?:i (?:hereby )?(?:agree|consent|acknowledge|certify|confirm|accept|declare|understand|attest|authori[sz]e)|do you (?:agree|consent|acknowledge)|privacy (?:policy|notice|statement)|terms (?:of|and)|gdpr|consent|signature|sign here|todays date|date signed)\b/;

/** An input that says itself what it holds. */
const PRIVATE_INPUT =
  'input[type="password"], input[autocomplete="one-time-code"], input[autocomplete*="password"], input[autocomplete^="cc-"], input[autocomplete^="bday"]';

/** Whether the user's answer to this question may be offered for saving. */
export function savable(field: Field): boolean {
  if (field.userOnly || field.kind === 'file' || field.row !== null) return false;
  if (field.meaning !== null && VOLUNTARY_MEANINGS.has(field.meaning)) return false;
  if (field.element.matches(PRIVATE_INPUT) || field.element.querySelector(PRIVATE_INPUT))
    return false;
  const asked = questionKey(field.question);
  if (asked === '') return false;
  if (VOLUNTARY.test(asked) || SECRET.test(asked) || CONSENT.test(asked)) return false;
  return !VOLUNTARY_SECTION.test(questionKey(field.section ?? ''));
}
