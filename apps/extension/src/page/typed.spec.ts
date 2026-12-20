// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Field, Site } from '../form/types';
import { AUTOSAVE_PAUSE_MS, AutoSave } from './autosave';
import { savable } from './savable';
import { TypedAnswers } from './typed';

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

describe('the answers the user gives', () => {
  const NOTICE = 'What is your notice period?';
  const WHY = 'Why do you want to work at Example Labs?';
  let site: Site;
  beforeEach(() => {
    site = form({ 'First Name': 'Sam', [NOTICE]: '', [WHY]: '' });
  });
  const fieldOf = (question: string) => site.fields().find((f) => f.question === question)!;
  const type = (watcher: TypedAnswers, question: string, text: string, trusted = true) => {
    boxOf(site, question).value = text;
    return watcher.notice(by(boxOf(site, question), trusted));
  };

  it('are kept as the user typed them, in a field the fill left or one it filled', () => {
    const watcher = new TypedAnswers(site);
    expect(type(watcher, NOTICE, ' One month ')?.question).toBe(NOTICE);
    expect(watcher.toKeep(fieldOf(NOTICE))).toBe('One month');
    type(watcher, 'First Name', 'Samuel');
    expect(watcher.toKeep(fieldOf('First Name'))).toBe('Samuel');
  });

  it('are only theirs: not what the fill wrote, nor what the page wrote by itself', () => {
    const watcher = new TypedAnswers(site);
    expect(type(watcher, NOTICE, 'written by the page', false)).toBeNull();
    expect(watcher.toKeep(fieldOf(NOTICE))).toBeNull();
    // Touched, and as the fill left it.
    type(watcher, 'First Name', 'Sam');
    expect(watcher.toKeep(fieldOf('First Name'))).toBeNull();
  });

  it('are kept once per change: a field left again as it was is not kept again', () => {
    const watcher = new TypedAnswers(site);
    type(watcher, NOTICE, 'One month');
    watcher.kept(fieldOf(NOTICE), 'One month');
    expect(watcher.toKeep(fieldOf(NOTICE))).toBeNull();
    type(watcher, NOTICE, 'Two months');
    expect(watcher.toKeep(fieldOf(NOTICE))).toBe('Two months');
    // Emptied: nothing to keep, and nothing is taken away.
    type(watcher, NOTICE, '');
    expect(watcher.toKeep(fieldOf(NOTICE))).toBeNull();
  });

  it('are never kept when they look like a number that says who someone is', () => {
    const watcher = new TypedAnswers(site);
    for (const number of ['123-45-67-89', 'DE 12 345 678 9', '85010112345']) {
      type(watcher, NOTICE, number);
      expect(watcher.toKeep(fieldOf(NOTICE)), number).toBeNull();
    }
    for (const answer of ['90 days', '60000', '85000 EUR', '01.03.2027', '2027-03-01', '10+']) {
      type(watcher, NOTICE, answer);
      expect(watcher.toKeep(fieldOf(NOTICE)), answer).toBe(answer);
    }
  });

  it('are never kept for a question only the user may answer, each time', () => {
    site = form({ 'What is your gender?': '', 'Do you have a criminal record?': '' });
    const watcher = new TypedAnswers(site);
    for (const question of ['What is your gender?', 'Do you have a criminal record?']) {
      type(watcher, question, 'Prefer not to say');
      expect(watcher.toKeep(fieldOf(question)), question).toBeNull();
    }
  });

  it('after Continue filling, what was kept stays kept and what the user touched stays theirs', () => {
    const watcher = new TypedAnswers(site);
    type(watcher, NOTICE, 'One month');
    watcher.kept(fieldOf(NOTICE), 'One month');
    type(watcher, WHY, 'I use it every day.');
    const after = new TypedAnswers(site, watcher);
    expect(after.toKeep(fieldOf(NOTICE))).toBeNull();
    expect(after.toKeep(fieldOf(WHY))).toBe('I use it every day.');
  });
});

describe('the answers are kept as the user leaves each field', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('once per edit: a change and a leave of one field in one pause are one save', () => {
    const saved: string[] = [];
    const saves = new AutoSave((id) => saved.push(id));
    saves.left('notice');
    saves.left('notice');
    vi.advanceTimersByTime(100);
    saves.left('why');
    expect(saved).toEqual([]);
    vi.advanceTimersByTime(AUTOSAVE_PAUSE_MS);
    expect(saved).toEqual(['notice', 'why']);
    vi.advanceTimersByTime(AUTOSAVE_PAUSE_MS * 10);
    expect(saved).toEqual(['notice', 'why']);
  });

  it('at once when the user submits, and never after the page is done', () => {
    const saved: string[] = [];
    const saves = new AutoSave((id) => saved.push(id));
    saves.left('notice');
    saves.flush();
    expect(saved).toEqual(['notice']);
    saves.left('why');
    saves.stop();
    vi.advanceTimersByTime(AUTOSAVE_PAUSE_MS * 10);
    saves.flush();
    expect(saved).toEqual(['notice']);
  });
});

describe('what may be saved from a form', () => {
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
