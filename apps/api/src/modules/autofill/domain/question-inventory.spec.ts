import type { FormQuestion } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { distinctQuestions } from './question-inventory.js';

const q = (question: string, options: string[] = []): FormQuestion => ({
  question,
  kind: options.length > 0 ? 'choice' : 'text',
  required: false,
  options,
});

describe('the distinct questions of many forms', () => {
  it('one question asked in two spellings is one, keyed as saved answers are', () => {
    const seen = distinctQuestions([
      q('What is your notice period?'),
      q('  what is your NOTICE period *'),
      q('Why are you looking for a new role?'),
    ]);
    expect(seen.map((s) => s.key)).toEqual([
      'what is your notice period',
      'why are you looking for a new role',
    ]);
    expect(seen[0]!.question).toBe('What is your notice period?');
  });

  it('a question with no words is left out', () => {
    expect(distinctQuestions([q('***'), q('?')])).toEqual([]);
  });

  it('keeps the options of a choice even when a form asked it first as text', () => {
    const [seen] = distinctQuestions([
      q('Which visa do you hold?'),
      q('Which visa do you hold?', ['H-1B', 'None']),
    ]);
    expect(seen).toMatchObject({ kind: 'choice', options: ['H-1B', 'None'] });
  });

  it('is in the order of the keys, so batches of them are the same on every run', () => {
    const one = distinctQuestions([q('b question'), q('a question'), q('c question')]);
    const two = distinctQuestions([q('c question'), q('a question'), q('b question')]);
    expect(one).toEqual(two);
    expect(one.map((s) => s.key)).toEqual(['a question', 'b question', 'c question']);
  });
});
