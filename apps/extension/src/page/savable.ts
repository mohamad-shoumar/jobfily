import { plainWords } from '@jobfily/shared';
import { anyOf } from '../answers/wording';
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
/**
 * In English and the other languages of the forms the filler reads, without accents (plainWords).
 * Words that also mean something else at work are left out: "santé" and "Gesundheitswesen" are an
 * industry, "alter" is SQL.
 */
const VOLUNTARY = anyOf([
  'gender|sex|pronouns?|transgender|sexual\\w*|sexuelle\\w*|orientation|lgbt\\w*',
  'geschlecht\\w*|sexe|sexo|sesso|genre|genero|geslacht|p[lł]ec',
  'race(?! condition)|racial|ethni\\w*|etni\\w*|hispanic|latin[oax]|national origin|rasse|herkunft|raza|raca|razza|afkomst',
  'veterans?|military|militai\\w*|militar\\w*|wehrdienst',
  'disabilit\\w*|disabled|neurodiver\\w*|\\w*behinder\\w*|handicap\\w*|rqth|discapacidad\\w*|minusvalia|deficiencia|deficiente|disabilita|invalidita|beperking\\w*|niepe[lł]nosprawn\\w*',
  '(?:health|medical) (?:condition|issue|problem|status|history|concern|information)s?|illness\\w*|disease\\w*|chronic\\w*|allerg\\w*|vaccinat\\w*',
  'gesundheitlich\\w*|gesundheitszustand|krankheit\\w*|(?:etat|problemes?) de sante|maladies?|(?:estado|problemas?) de (?:salud|saude)|enfermedad\\w*|doencas?|(?:stato|problemi) di salute|malattia|ziektes?|gezondheidstoestand',
  'religio\\w*|faith|belief|konfession\\w*|kirchensteuer\\w*|geloof|wyznanie',
  '(?:trade|labou?r) unions?|member of (?:a|any) union|(?<!european )union (?:member\\w*|affiliation)|gewerkschaft\\w*|syndicat\\w*|syndical\\w*|sindicat\\w*|sindacat\\w*|sindacal\\w*|vakbond\\w*',
  'marital|familienstand|etat civil|situation (?:familiale|matrimoniale)|estado civil|stato civile|burgerlijke staat|stan cywilny',
  'dependants?|dependents?|children|kinder|enfants|hijos|filhos|figli|pregnan\\w*|schwanger\\w*|enceinte|embaraz\\w*|zwanger\\w*',
  'birth|birthday|birthdate|dob|born|age|geburt\\w*|geboren|wie alt|naissance|nacimiento|nascimento|nascita|edad|idade|geboorte\\w*|leeftijd|urodz\\w*|f[oø]dsels\\w*',
]);
const VOLUNTARY_SECTION =
  /\b(?:voluntary|self identif\w*|equal (?:employment )?opportunit\w*|eeoc?|diversity|demographics?|inclusion|ofccp)\b/;

/** Secrets, codes and numbers that identify a person or an account. */
const SECRET = anyOf([
  'passwor[dt]\\w*|passcode|kennwort|mot de passe|contrasena|senha|wachtwoord|has[lł]o|losenord|passord|pin|otp|captcha',
  '(?:verification|security|confirmation|one time|access|login|auth\\w*) code|code (?:we )?(?:sent|emailed)',
  '(?:bestatigungs|verifizierungs|sicherheits)code|code de (?:verification|securite|confirmation)|codigo de (?:verificacion|seguridad|confirmacion|verificacao|seguranca|confirmacao)|codice di (?:verifica|sicurezza|conferma)|verificatiecode',
  'social (?:security|insurance)|ssn|national insurance|securite sociale|seguridad social|seguranca social|sozialversicherung\\w*|rentenversicherung\\w*',
  // "Do you hold a passport?" and "a driver's licence?" may be saved; their numbers may not.
  '(?:passport|tax|identity|identification|id|licen[cs]e|ni|sin|pan|cpr) (?:number|no|nr|code|card)|personal identification',
  '(?:national|government|state|citizen|resident|personal|civil|emirates|qatar|saudi) id|iqama|aadhaar|aadhar|nric',
  'reisepass\\w*|passnummer|personalausweis\\w*|ausweisnummer|steuer ?(?:id|nummer|identifikationsnummer)|passeport|pasaporte|passaporte|paspoort\\w*',
  'numero (?:de |di )?(?:identi\\w*|fiscal\\w*|contribuinte|dni|nie|nif)|carte didentite|codice fiscale|cpf|bsn|burgerservicenummer|pesel|personnummer|f[oø]dselsnummer|henkilotunnus',
  // Short ones that are other words elsewhere ("sin", "nie"): only as the whole question.
  '^(?:(?:dni|nie|nif|nit|nss|rfc|curp|sin|pan|ni|id|o|or) ?)+$',
  'iban|bank account|card number|account number|kontonummer|compte bancaire|cuenta bancaria|conta bancaria|conto (?:bancario|corrente)|bankrekening\\w*|kreditkarte\\w*',
]);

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
  const asked = plainWords(field.question);
  if (asked === '') return false;
  if (VOLUNTARY.test(asked) || SECRET.test(asked) || CONSENT.test(asked)) return false;
  return !VOLUNTARY_SECTION.test(plainWords(field.section ?? ''));
}

const DATE = /^\d{1,4}[./-]\d{1,2}[./-]\d{1,4}$/;
/** A number of eight digits or more that is no date may say who someone is, whatever was asked. */
export function looksLikeId(answer: string): boolean {
  const signs = answer.replace(/[\s./-]/g, '');
  const digits = signs.replace(/\D/g, '').length;
  return (
    !DATE.test(answer) && /^[A-Z\d]+$/i.test(signs) && digits >= 8 && digits * 2 > signs.length
  );
}
