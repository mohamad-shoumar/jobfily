import { describe, expect, it } from 'vitest';
import type { Field } from '../form/types';
import { draftRequest, isWritten } from './draft';

describe('questions the user’s own Claude could draft', () => {
  it.each<[string, Field['kind'], boolean]>([
    // iwoca, on Ashby.
    ['Why are you looking for a new role?', 'long_text', true],
    ["Describe the most complex system you've owned in production.", 'long_text', true],
    ['What is your academic background?', 'long_text', true],
    // Made up.
    ['Why do you want to join?', 'text', true],
    ['Describe your ideal team', 'text', true],
    ['Tell us about a project you are proud of', 'text', true],
    ['What motivates you?', 'text', true],
    ['Full name', 'text', false],
    ['LinkedIn URL', 'text', false],
    ['What are your salary expectations?', 'text', false],
    ['Why?', 'choice', false],
    ['Cover letter', 'file', false],
  ])('"%s" (%s): %s', (question, kind, written) => {
    expect(isWritten(question, kind)).toBe(written);
  });

  it('the request names the company, in Joblify', () => {
    expect(draftRequest('iwoca')).toBe("Draft my answers to iwoca's application form in Joblify");
    expect(draftRequest('Acme Robotics')).toBe(
      "Draft my answers to Acme Robotics' application form in Joblify",
    );
    expect(draftRequest(' ')).toBe('Draft my answers to this application form in Joblify');
  });
});
