import { describe, expect, it } from 'vitest';
import { isAboutCompany, plainWords, questionKey, withoutInvisible } from './questions.js';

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
  it('keeps the signs that change what is asked', () => {
    const pay = ['€', '$', '₹', '£', '¥', '₪'].map((c) =>
      questionKey(`Expected annual salary (${c})`),
    );
    expect(new Set(pay).size).toBe(6);
    expect(questionKey('Expected annual salary, $')).toBe(pay[1]);
    expect(questionKey('> 5 years of experience?')).not.toBe(
      questionKey('< 5 years of experience?'),
    );
    expect(questionKey('>5 years of experience')).toBe(questionKey('> 5 years of experience?'));
    expect(questionKey('Available 50%?')).not.toBe(questionKey('Available 50?'));
  });
  it('drops accents on Latin letters only: elsewhere a mark makes another word', () => {
    expect(questionKey('पति का नाम')).not.toBe(questionKey('पिता का नाम')); // husband's, father's name
    expect(questionKey('какой стаж')).not.toBe(questionKey('какои стаж'));
    expect(questionKey('पति का नाम?')).toBe('पति का नाम');
    expect(questionKey('Où êtes-vous né ?')).toBe('ou etes vous ne');
  });
  it('tells long questions apart that differ only past the length of a key', () => {
    const preamble =
      'We process your data under the policy linked below and keep it for a year. '.repeat(9);
    const one = questionKey(`${preamble}Do you agree?`);
    expect(one).not.toBe(questionKey(`${preamble}Are you over 18?`));
    expect(one).toBe(questionKey(`${preamble.toUpperCase()} Do you agree`));
    expect(one).toHaveLength(500);
  });
  it('ignores characters nobody sees', () => {
    for (const hidden of [
      '\u200b',
      '\u2060',
      '\u00ad',
      '\u200c',
      '\u200d',
      '\ufeff',
      '\u0007',
      '\u3164',
    ])
      expect(questionKey(`Desired sal${hidden}ary`)).toBe('desired salary');
    expect(questionKey('\u200b\ufe0f')).toBe('');
  });
  it('is empty when nothing is asked', () => {
    expect(questionKey(' * ?')).toBe('');
    expect(questionKey('($) + \u0301')).toBe('');
  });
});

describe('plainWords', () => {
  it('is only the words: no accents, punctuation, currency or invisible characters', () => {
    expect(plainWords('Expected s\u200balary ($)? *')).toBe('expected salary');
    expect(plainWords('Años de C++')).toBe('anos de c++');
  });
});

describe('withoutInvisible', () => {
  it('keeps line breaks and tabs', () => {
    expect(withoutInvisible('a\u200bb\n\tc\u0000')).toBe('ab\n\tc');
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
  it('"about us" in capitals is the company, and "US" before a word the country', () => {
    expect(about('HOW DID YOU HEAR ABOUT US? Please select one.')).toBe(true);
    expect(about('How did you hear about US?')).toBe(true);
    expect(about('What do you know About Us and our work?')).toBe(true);
    expect(about('What do you know about US tax law?')).toBe(false);
  });
  it('an answer that names the company is about one company', () => {
    expect(about('What would you build first?', 'A new app for Example Labs.')).toBe(true);
  });
  it('a question about the applicant is for all jobs', () => {
    expect(about('What is your notice period?', 'One month')).toBe(false);
    expect(about('Do you have a US work permit?', 'Yes')).toBe(false);
    expect(about('Years of experience with TypeScript', '4')).toBe(false);
  });
  it('a possessive, a brand inside the legal name, or the name spaced otherwise names the company', () => {
    expect(
      isAboutCompany('Why us?', "ADAPTERA's network automation stood out to me", 'ADAPTERA'),
    ).toBe(true);
    expect(
      about('What would you build first?', 'Something for Monzo’s app', 'Monzo Bank Ltd'),
    ).toBe(true);
    expect(about('What would you build first?', 'A budget view in Monzo', 'Monzo Bank Ltd')).toBe(
      true,
    );
    expect(about('What would you build first?', 'Faster payouts at Adyen', 'Adyen N.V.')).toBe(
      true,
    );
    expect(about('What would you build first?', "Wise's transfer tracker", 'Wise plc')).toBe(true);
    expect(about('What would you build first?', 'A Stripe-like API', 'Stripe, LLC')).toBe(true);
    expect(about('What would you build first?', 'Voices for ElevenLabs', 'Eleven Labs')).toBe(true);
    expect(about('What would you build first?', 'Voices for Eleven Labs', 'ElevenLabs')).toBe(true);
    expect(about('What draws you to ElevenLabs’s work?', 'x', 'Eleven Labs Inc.')).toBe(true);
  });
  it('a shortened brand counts only as a name, with its capital', () => {
    expect(about('What would you build first?', 'For example, a CLI')).toBe(false);
    expect(about('What would you build first?', 'A bank app', 'Monzo Bank Ltd')).toBe(false);
    expect(about('What would you build first?', 'Eleven small tools', 'ElevenLabs')).toBe(false);
  });
  it('a company name inside another word does not count', () => {
    expect(isAboutCompany('Are you comfortable on call?', 'Yes, remotely', 'Remote')).toBe(false);
    expect(isAboutCompany('Link to your portfolio', 'x', 'Port')).toBe(false);
  });
});
