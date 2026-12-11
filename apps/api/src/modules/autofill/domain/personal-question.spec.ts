import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { untrusted } from '../../mcp/domain/untrusted-text.js';
import { asksAboutPerson } from './personal-question.js';

const asks = (question: string, options: string[] = []) => asksAboutPerson({ question, options });

interface GreenhouseReply {
  questions: { label: string; fields: { values: { label: string }[] }[] }[];
  compliance: { questions: { label: string; fields: { values: { label: string }[] }[] }[] }[];
  demographic_questions: { questions: { label: string; answer_options: { label: string }[] }[] };
}
const monzo = (
  JSON.parse(
    readFileSync(
      new URL('../infrastructure/__fixtures__/greenhouse-monzo-6635595.json', import.meta.url),
      'utf8',
    ),
  ) as { reply: GreenhouseReply }
).reply;

describe('a question about who the user is, which only they answer', () => {
  it("every self-identification question of Monzo's real form, and none of its others", () => {
    const own = monzo.questions.map((q) => ({
      question: q.label,
      options: (q.fields[0]?.values ?? []).map((v) => v.label),
    }));
    expect(own.filter(asksAboutPerson).map((q) => q.question)).toEqual([
      'If you’d like to, please share your preferred pronouns (eg. they/them/theirs, she/her/hers).',
    ]);
    const compliance = monzo.compliance.flatMap((c) => c.questions);
    expect(compliance.length).toBeGreaterThan(0);
    for (const q of compliance) expect(asks(q.label), q.label).toBe(true);
    const survey = monzo.demographic_questions.questions;
    expect(survey.length).toBeGreaterThan(5);
    for (const q of survey) expect(asks(q.label), q.label).toBe(true);
  });

  it.each([
    // Dropbox and Inbox Business Technologies, as recorded in __fixtures__.
    'What are your personal pronouns?',
    'Do you have a disability or chronic condition (physical, visual, auditory, cognitive, mental, emotional, or other) that substantially limits one or more of your major life activities?',
    'DisabilityStatus',
    'Are you Hispanic/Latino?',
    'Are you a protected veteran?',
    'Have you ever served in the military?',
    'What is your race?',
    'Race/Ethnicity',
    'Date of birth',
    'How old are you?',
    'Age',
    'What is your age group?',
    'Marital status',
    'What is your religion or belief?',
    'Nationality',
    'What is your sex?',
    'Do you have caring responsibilities?',
    'Geschlecht',
    'Haben Sie eine Schwerbehinderung?',
    'Date de naissance',
    'Género',
  ])('%s', (question) => {
    expect(asks(question)).toBe(true);
  });

  it('a question whose options let you not say, whatever its words', () => {
    expect(asks('Which of these fits you best?', ['Woman', 'Man', 'Prefer not to say'])).toBe(true);
    expect(asks('Status', ['Yes', 'No', "I don't wish to answer"])).toBe(true);
    expect(asks('Group', ['A', 'Decline To Self Identify'])).toBe(true);
    expect(asks('Tell us', ['A', 'Do not want to specify'])).toBe(true);
  });

  it.each([
    'Tell us how you fixed a race condition.',
    'What attracted you to Monzo?',
    'How do you manage your time?',
    'Which languages and frameworks have you used?',
    'Describe a page you built and its performance.',
    'Do you have experience managing a team?',
    'How would you improve our package manager?',
    'Are you over 18?',
    'What is your notice period?',
    'Sexual harassment training completed?',
    'Do you believe in testing?',
  ])('not: %s', (question) => {
    expect(asks(question, ['Yes', 'No'])).toBe(false);
  });

  // Made up: the text an assistant reads has these characters taken out.
  it.each([
    'What is your gen\u200bder?',
    'What is your e\u2060thnicity?',
    'Your dis\u00adability',
    'Are you a vet\u0007eran?',
    'your\u200bGender',
  ])('a hidden character does not make it look ordinary: %j', (question) => {
    expect(asks(untrusted(question, 1000).text!)).toBe(true);
    expect(asks(question)).toBe(true);
    expect(asks('Anything else?', ['Yes', 'Prefer n\u200bot to say'])).toBe(true);
  });
});
