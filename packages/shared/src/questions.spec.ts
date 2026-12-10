import { describe, expect, it } from 'vitest';
import { isAboutCompany, questionKey } from './questions.js';

describe('questionKey', () => {
  it('ignores case, accents, punctuation, spacing and required marks', () => {
    const key = questionKey('What is your notice period?');
    expect(questionKey('  What is your  NOTICE period? *')).toBe(key);
    expect(questionKey('What is your notice period (required)')).toBe(key);
    expect(questionKey('Résumé')).toBe(questionKey('Resume'));
    expect(questionKey("What's your GitHub?")).toBe('whats your github');
  });
  it('keeps questions about different things apart', () => {
    expect(questionKey('Years of C++ experience')).not.toBe(questionKey('Years of C experience'));
    expect(questionKey('Years of C# experience')).not.toBe(questionKey('Years of C experience'));
    expect(questionKey('Are you required to relocate?')).toContain('required');
  });
  it('is empty when nothing is asked', () => {
    expect(questionKey(' * ?')).toBe('');
  });
});

describe('isAboutCompany', () => {
  const about = (q: string, a = 'x', c = 'Example Labs, Inc.') => isAboutCompany(q, a, c);
  it('a question naming the company, us, our or the role is about one company', () => {
    expect(about('Why do you want to work at Example Labs?')).toBe(true);
    expect(about('What excites you about our mission?')).toBe(true);
    expect(about('How did you hear about us?')).toBe(true);
    expect(about('Why are you a good fit for this role?')).toBe(true);
    expect(about('Cover letter')).toBe(true);
    expect(about('Why are you interested in joining?')).toBe(true);
  });
  it('an answer that names the company is about one company', () => {
    expect(about('What would you build first?', 'A new app for Example Labs.')).toBe(true);
  });
  it('a question about the applicant is for all jobs', () => {
    expect(about('What is your notice period?', 'One month')).toBe(false);
    expect(about('Do you have a US work permit?', 'Yes')).toBe(false);
    expect(about('Years of experience with TypeScript', '4')).toBe(false);
  });
  it('a company name inside another word does not count', () => {
    expect(isAboutCompany('Are you comfortable on call?', 'Yes, remotely', 'Remote')).toBe(false);
    expect(isAboutCompany('Link to your portfolio', 'x', 'Port')).toBe(false);
  });
});
