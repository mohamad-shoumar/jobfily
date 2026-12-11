// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import type { Field, Site } from '../form/types';
import { savable } from './savable';
import { merge, toSave, TypedAnswers } from './typed';

// The questions are the ones real forms ask (Greenhouse, Lever and Ashby postings, 2026-12-11).

/** A form of text boxes: the label, and what stands in the box. */
function form(questions: Record<string, string>): Site {
  document.body.innerHTML = '';
  const fields = Object.entries(questions).map(([question, value], i) => {
    const element = document.createElement('input');
    element.value = value;
    document.body.append(element);
    return field(question, { id: `f${i}`, element });
  });
  return {
    fields: () => fields,
    read: (f: Field) => [(f.element as HTMLInputElement).value].filter((v) => v !== ''),
  } as Partial<Site> as Site;
}

function field(question: string, over: Partial<Field> = {}): Field {
  return {
    id: 'f',
    question,
    kind: 'text',
    required: false,
    options: [],
    meaning: null,
    row: null,
    section: null,
    userOnly: false,
    element: document.createElement('input'),
    ...over,
  };
}

const boxOf = (site: Site, question: string) =>
  site.fields().find((f) => f.question === question)!.element as HTMLInputElement;
const by = (element: Element, isTrusted: boolean) =>
  ({ isTrusted, composedPath: () => [element, document.body] }) as unknown as Event;

describe('the answers the user types', () => {
  const NOTICE = 'What is your notice period?';
  const WHY = 'Why do you want to work at Example Labs?';
  let site: Site;
  beforeEach(() => {
    site = form({ 'First Name': 'Sam', [NOTICE]: '', [WHY]: '' });
  });
  const type = (watcher: TypedAnswers, question: string, text: string, trusted = true) => {
    boxOf(site, question).value = text;
    watcher.notice(by(boxOf(site, question), trusted));
  };

  it('are offered in two groups: for all jobs, and for this company only', () => {
    const watcher = new TypedAnswers(site, 'Example Labs, Inc.', []);
    type(watcher, NOTICE, 'One month');
    type(watcher, WHY, 'I use it every day.');
    expect(toSave(watcher.now())).toEqual({
      forAllJobs: [{ question: NOTICE, answer: 'One month' }],
      forThisJob: [{ question: WHY, answer: 'I use it every day.' }],
    });
  });

  it('are only theirs: not what Autofill filled, nor what the page wrote by itself', () => {
    const watcher = new TypedAnswers(site, 'Example Labs', []);
    type(watcher, 'First Name', 'Samuel');
    type(watcher, NOTICE, 'written by the page', false);
    expect(watcher.now()).toEqual([]);
  });

  it('are not offered when they are saved already', () => {
    const saved = [{ question: 'What is your notice period', answer: 'One month' }];
    const watcher = new TypedAnswers(site, 'Example Labs', saved);
    type(watcher, NOTICE, 'One month');
    expect(watcher.now()).toEqual([]);
  });

  it('are not ticked when they look like a number that says who someone is, also while it is typed', () => {
    const watcher = new TypedAnswers(site, 'Example Labs', []);
    for (const number of ['123-45-67-89', 'DE 12 345 678 9', '85010112345']) {
      type(watcher, NOTICE, number);
      expect(watcher.now()[0], number).toMatchObject({ save: false });
    }
    const plain = ['90 days', '60000', '85000 EUR', '120000 EUR', '01.03.2027', '2027-03-01'];
    for (const answer of [...plain, 'From 2027 on, after 30 days', '10+']) {
      type(watcher, NOTICE, answer);
      expect(watcher.now()[0], answer).toMatchObject({ save: true });
    }
    const onPage = new Set(['what is your notice period']);
    type(watcher, NOTICE, '8501');
    const begun = watcher.now();
    type(watcher, NOTICE, '85010112345');
    const [whole] = merge(begun, watcher.now(), onPage, []);
    expect(whole).toMatchObject({ save: false });
    // Ticked by hand, it stays so.
    expect(merge([{ ...whole!, save: true }], watcher.now(), onPage, [])[0]?.save).toBe(true);
  });

  it('are still theirs after Continue filling', () => {
    const watcher = new TypedAnswers(site, 'Example Labs', []);
    type(watcher, NOTICE, 'One month');
    const after = new TypedAnswers(site, 'Example Labs', [], watcher);
    expect(after.now().map((t) => t.answer)).toEqual(['One month']);
  });

  it('keep the tick and the group the user chose while they type on, and one about the company never goes to all jobs', () => {
    const watcher = new TypedAnswers(site, 'Example Labs', []);
    type(watcher, NOTICE, 'One month');
    const chosen = watcher.now().map((t) => ({ ...t, save: false, group: 'company' as const }));
    const onPage = new Set(['what is your notice period']);
    type(watcher, NOTICE, 'One month, from Example Labs’ offer');
    const [now] = merge(chosen, watcher.now(), onPage, []);
    expect(now).toMatchObject({ save: false, group: 'company', aboutCompany: true });
    expect(toSave([{ ...now!, save: true, group: 'all' }]).forAllJobs).toEqual([]);
  });

  it('an answer taken back is not offered, one from an earlier page still is', () => {
    const earlier = { question: 'City', answer: 'Porto', aboutCompany: false } as const;
    const kept = { ...earlier, group: 'all', save: true } as const;
    const gone = { ...kept, question: NOTICE, answer: 'One month' };
    const onPage = new Set(['what is your notice period']);
    expect(merge([kept, gone], [], onPage, [])).toEqual([kept]);
    expect(merge([kept, gone], [], onPage, ['city\nPorto'])).toEqual([]);
  });
});

describe('what may be offered for saving', () => {
  it.each([
    'What is your notice period?',
    'Are you willing to relocate to Berlin?',
    'How many years of experience do you have with TypeScript?',
    'What are your salary expectations?',
    'What languages do you speak?',
    'Describe a race condition you fixed.',
    'How did you hear about this job?',
    // Near the words for a number, a birth, an illness or a union, and about none of them.
    'Are you authorized to work in the European Union?',
    'Are you a citizen of a European Union member state?',
    'Do you have experience in health tech?',
    'Haben Sie Erfahrung im Gesundheitswesen?',
    'Do you have a valid driver’s license?',
    '¿Puede trabajar sin supervisión?',
    'Have you written an RFC?',
    'How many ALTER TABLE migrations have you run on a live database?',
    'Wie viele Jahre Berufserfahrung haben Sie?',
    'Quel est votre préavis ?',
  ])('yes: %s', (question) => expect(savable(field(question))).toBe(true));

  it.each([
    'Gender',
    'What are your pronouns?',
    'Are you Hispanic/Latino?',
    'Veteran Status',
    'Disability Status',
    'How would you describe your racial/ethnic background?',
    'What is your date of birth?',
    'Password',
    'Enter the verification code we emailed you',
    'Security code',
    'Social Security Number',
    'I agree to the Privacy Policy',
    'Do you consent to the processing of your data?',
    'Signature',
    'Social Insurance Number (SIN)',
    'NI number',
    'Aadhaar number',
    'PAN number',
    'Driver’s license number',
    'Emirates ID',
    'BSN',
    'PESEL',
    'Steuer-ID',
    'Sozialversicherungsnummer',
    'Numéro de sécurité sociale',
    'DNI / NIE',
    'Codice fiscale',
    'CPF',
    'Personal identification number',
    'Passwort',
    'Mot de passe',
    'Contraseña',
    'Wachtwoord',
    'Bestätigungscode',
    'Geburtsdatum',
    'Date de naissance',
    'Fecha de nacimiento',
    'Geboortedatum',
    'Geschlecht',
    'Sexe',
    'Familienstand',
    'Estado civil',
    'Konfession',
    'Ethnische Zugehörigkeit',
    'Schwerbehinderung',
    'Avez-vous une reconnaissance de travailleur handicapé ?',
    '¿Tiene alguna discapacidad?',
    'Do you have any health conditions?',
    'Haben Sie gesundheitliche Einschränkungen?',
    'Trade union membership',
    'Are you a member of a union?',
    'Gewerkschaftszugehörigkeit',
  ])('never: %s', (question) => expect(savable(field(question))).toBe(false));

  it('never by what the form says the field is: a file, a consent, a survey, a secret', () => {
    const secret = document.createElement('input');
    secret.autocomplete = 'one-time-code';
    for (const over of [
      { kind: 'file' },
      { userOnly: true },
      { meaning: 'ethnicity' },
      { section: 'Voluntary Self-Identification' },
      { section: 'U.S. Equal Employment Opportunity information' },
      { element: secret },
    ] satisfies Partial<Field>[])
      expect(savable(field('Please specify', over)), JSON.stringify(over)).toBe(false);
  });
});
