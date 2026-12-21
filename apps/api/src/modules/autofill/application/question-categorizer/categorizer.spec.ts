import { QUESTION_CATEGORIES, UNKNOWN_CATEGORY } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import {
  type ModelReply,
  ModelUnavailableError,
  type TagModel,
} from '../../../catalog/application/ports/tag-model.js';
import type { SeenQuestion } from '../../domain/question-inventory.js';
import recorded from './__fixtures__/claude-haiku-reply-2026-12-20.json' with { type: 'json' };
import { QuestionCategorizer } from './categorizer.js';
import { BATCH_SIZE, categorizePrompt, categorizerSystem, categorizerVersion } from './prompt.js';
import { readReply } from './replies.js';

// A real reply of Claude Haiku through the Claude Code CLI to eight questions of real forms
// (__fixtures__/claude-haiku-reply-2026-12-20.json). Replies marked "hand-written" are not real.

const questions = recorded.questions as SeenQuestion[];
const REAL: ModelReply = recorded.reply;

function model(...answers: (ModelReply | Error)[]): TagModel & { prompts: string[] } {
  const prompts: string[] = [];
  return {
    name: 'claude-haiku-5-5',
    prompts,
    complete: async (prompt) => {
      prompts.push(prompt.user);
      const answer = answers.shift();
      if (answer === undefined) throw new Error('no more replies');
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}
const handWritten = (answers: unknown[]): string => JSON.stringify({ answers });

describe('the prompt', () => {
  it('lists every category with its examples, and asks for unknown when none fits', () => {
    const system = categorizerSystem();
    for (const c of QUESTION_CATEGORIES) {
      expect(system).toContain(`- ${c.id}: `);
      expect(system).toContain(JSON.stringify(c.examples[0]));
    }
    expect(system).toContain(`"${UNKNOWN_CATEGORY}"`);
  });

  it("sends each question with its kind and a choice's options, numbered from 1", () => {
    const sent = JSON.parse(categorizePrompt(questions).user) as {
      questions: { n: number; question: string; options?: string[] }[];
    };
    expect(sent.questions.map((q) => q.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const heard = sent.questions.find((q) => q.question.startsWith('How did you hear'));
    expect(heard?.options).toContain('Glassdoor');
    expect(
      sent.questions.find((q) => q.question.startsWith('What is your reason')),
    ).not.toHaveProperty('options');
  });

  it('a change to the category list is a new version: what an older list set can be told apart', () => {
    const now = categorizerVersion('claude-haiku-5-5');
    expect(now).toBe(recorded.version);
    expect(categorizerSystem(QUESTION_CATEGORIES.slice(1))).not.toBe(categorizerSystem());
    expect(categorizerVersion('another-model')).not.toBe(now);
  });

  it('asks a batch small enough for one reply', () => {
    expect(BATCH_SIZE).toBeGreaterThanOrEqual(10);
    expect(BATCH_SIZE).toBeLessThanOrEqual(50);
  });
});

describe("the model's reply", () => {
  it('a real reply gives each question its category, in order', () => {
    const results = readReply(REAL.content, questions.length)!;
    const byQuestion = new Map(questions.map((q, i) => [q.question, results[i]!]));
    expect(
      byQuestion.get('What is your reason for leaving your current or most recent 3 employers?'),
    ).toEqual({
      category: 'why_leaving',
      subject: null,
      confident: true,
    });
    expect(byQuestion.get('Please select your fluency in English')).toEqual({
      category: 'language_level',
      subject: 'english',
      confident: true,
    });
    expect(byQuestion.get('Do you have experience in cybersecurity SaaS?')).toMatchObject({
      category: 'tool_experience',
      subject: 'cybersecurity saas',
    });
    // The model was not sure what "Location Cost Tier" asks: it is never used.
    expect(byQuestion.get('Location Cost Tier')?.confident).toBe(false);
  });

  it('a category not on the list is unknown, and never confident (hand-written)', () => {
    expect(readReply(handWritten([{ n: 1, category: 'favourite_colour', sure: true }]), 1)).toEqual(
      [{ category: UNKNOWN_CATEGORY, subject: null, confident: false }],
    );
    expect(readReply(handWritten([{ n: 1, category: 'unknown', sure: true }]), 1)).toEqual([
      { category: UNKNOWN_CATEGORY, subject: null, confident: false },
    ]);
  });

  it('a category with a subject but none named is not confident; one without keeps no subject (hand-written)', () => {
    expect(
      readReply(
        handWritten([{ n: 1, category: 'years_experience', subject: null, sure: true }]),
        1,
      ),
    ).toEqual([{ category: 'years_experience', subject: null, confident: false }]);
    expect(
      readReply(handWritten([{ n: 1, category: 'why_leaving', subject: 'python', sure: true }]), 1),
    ).toEqual([{ category: 'why_leaving', subject: null, confident: true }]);
    expect(
      readReply(
        handWritten([{ n: 1, category: 'years_experience', subject: ' Python! ', sure: true }]),
        1,
      ),
    ).toEqual([{ category: 'years_experience', subject: 'python', confident: true }]);
  });

  it('a reply that is not one answer per question is refused whole (hand-written)', () => {
    const one = { n: 1, category: 'email', sure: true };
    expect(readReply(handWritten([one]), 2)).toBeNull();
    expect(readReply(handWritten([one, { ...one }]), 2)).toBeNull();
    expect(readReply(handWritten([one, { n: 3, category: 'email', sure: true }]), 2)).toBeNull();
    expect(readReply('Sure! Here are the categories.', 1)).toBeNull();
    expect(readReply(handWritten([{ n: 1, category: 'email', sure: 'yes' }]), 1)).toBeNull();
  });

  it('a reply in a code fence still reads (hand-written)', () => {
    expect(
      readReply('```json\n' + handWritten([{ n: 1, category: 'email', sure: true }]) + '\n```', 1),
    ).toEqual([{ category: 'email', subject: null, confident: true }]);
  });
});

describe('the categorizer', () => {
  it('one call per batch, with its cost', async () => {
    const categorizer = new QuestionCategorizer(model(REAL));
    const batch = await categorizer.categorize(questions);
    expect(batch.results).toHaveLength(questions.length);
    expect(batch.usage?.costUsd).toBe(REAL.usage.costUsd);
    expect(categorizer.version).toBe(recorded.version);
  });

  it('a failed call or an unreadable reply leaves the batch uncategorised', async () => {
    const categorizer = new QuestionCategorizer(
      model(new Error('timed out'), { content: 'no', usage: REAL.usage }),
    );
    expect(await categorizer.categorize(questions)).toMatchObject({ results: null, usage: null });
    expect(await categorizer.categorize(questions)).toMatchObject({
      results: null,
      failure: 'invalid_reply',
      usage: REAL.usage,
    });
  });

  it('a model nobody can use stops the work', async () => {
    const categorizer = new QuestionCategorizer(model(new ModelUnavailableError('signed out')));
    await expect(categorizer.categorize(questions)).rejects.toThrow(ModelUnavailableError);
  });
});
