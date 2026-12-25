import { plainWords } from '@jobfily/shared';
import type { Field } from '../form/types';
import { anyOf } from './wording';

/** What only the user may say: consents, signatures, and questions that check for a person. */

const CONSENT = anyOf([
  'agree|consent\\w*|acknowledge\\w*|certify|certification that|hereby|attest|declare|gdpr',
  // "What is the lowest salary you would accept?" is none.
  '(?:i|do you|and|you) accept|accept (?:the|our|these|all|terms)',
  'i (?:confirm|affirm|verify|authori[sz]e|understand|have read)|do you (?:understand|confirm)',
  '(?:privacy|data protection) (?:policy|notice|statement|terms)|terms (?:(?:and )?conditions|of (?:use|service))',
  'opt in|opt out|truthful|accurate|background check',
  '(?:keep|store|retain|save|process|hold)\\w* (?:your|my)(?: \\w+){0,2} (?:data|cv|resume|application|details|information|profile)|(?:share|use) (?:your|my)(?: personal)? data',
  'talent (?:pool|community|network)|future (?:job|jobs|openings|opportunities|roles)',
  'text messages?|sms|whatsapp|newsletter|marketing (?:emails?|communications?)|receive (?:\\w+ ){0,3}(?:messages|updates|emails|communications|notifications)',
  // The same in other languages, without accents.
  'datenschutz\\w*|einwillig\\w*|zustimm\\w*|einverstanden|akzeptiere|bestatige|stimme\\b.*\\bzu',
  'jaccepte|jautorise|je (?:consens|certifie|confirme|reconnais)|consentement|politique de confidentialite|donnees personnelles|(?:mes|vos) donnees',
  'acepto|autorizo|consiento|declaro|confirmo|politica de (?:privacidad|privacidade)|(?:mis|sus|tus|meus|seus) (?:datos|dados)|(?:datos|dados) (?:personales|pessoais)',
  'aceito|concordo|consinto|accetto|acconsento|autorizzo|(?:miei|tuoi|suoi) dati|dati personali',
  'akkoord|toestemming|privacybeleid|privacyverklaring|wyrazam|zgod\\w+',
]);
const PERSON_CHECK =
  /\bhuman\b(?! (?:resources|capital|rights|centered|computer|in the loop|review|factors))|\b(?:robot|captcha)\b|\byou(?: are|re) (?:an? )?(?:\w+ ){0,3}(?:ai|llm|bot|agent|language model)\b/;
const SIGNATURE = /\bsignature\b|^sign(?:ed)?\b|\bsign here\b|^todays date$|\bdate signed\b/;
const SUM = /\bwhat is \d+\s*[+x×*-]\s*\d+/i;

export function isForTheUser(question: string): boolean {
  const key = plainWords(question);
  return (
    [CONSENT, PERSON_CHECK, SIGNATURE].some((pattern) => pattern.test(key)) || SUM.test(question)
  );
}

/** Words no other language in Latin letters has. */
const ENGLISH = /\b(?:the|you|your|what|which|how|with|my|our)\b/;
/**
 * A box, or a list of yes and no, whose question is a sentence in another language may be a consent in
 * words the list above does not have, so no kept answer is put there.
 */
export function mayBeConsent({ kind, question }: Field, options: string[]): boolean {
  const isList = kind === 'choice' || kind === 'multi_choice';
  if (kind !== 'yes_no' && !(isList && options.length <= 3)) return false;
  const key = plainWords(question);
  const otherScript = /(?!\p{Script=Latin})\p{L}/u.test(key);
  return otherScript || (key.split(' ').length > 3 && !ENGLISH.test(key));
}
