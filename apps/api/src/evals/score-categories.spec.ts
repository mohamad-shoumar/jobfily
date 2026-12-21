import { QUESTION_CATEGORIES, categoryOf, questionKey } from '@jobfily/shared';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CategoryLabelFile, type CategoryLabel } from './labels.js';
import { type CategoryCase, rightCategory, scoreCategories } from './score-categories.js';

const label = (over: Partial<CategoryLabel> = {}): CategoryLabel => ({
  id: 'ashby:example:1',
  site: 'ashby',
  board: 'example',
  question: 'Why are you leaving your current job?',
  kind: 'long_text',
  options: [],
  category: 'why_leaving',
  ...over,
});
const answer = (category: string, confident = true, subject: string | null = null) => ({
  category,
  subject,
  confident,
});
const metric = (cases: CategoryCase[], name: string) =>
  scoreCategories(cases).find((m) => m.name === name)!;

describe('scoring eval 8: reworded questions', () => {
  it('a category is right when it is the label, with one of its subjects when it names one', () => {
    expect(rightCategory(label(), answer('why_leaving'))).toBe(true);
    expect(rightCategory(label(), answer('why_company'))).toBe(false);
    const years = label({ category: 'years_experience', subjects: ['go', 'golang'] });
    expect(rightCategory(years, answer('years_experience', true, 'Golang'))).toBe(true);
    expect(rightCategory(years, answer('years_experience', true, 'python'))).toBe(false);
    expect(rightCategory(years, answer('years_experience', true, null))).toBe(false);
    expect(rightCategory(label({ category: 'unknown' }), answer('unknown', false))).toBe(true);
    expect(rightCategory(label(), undefined)).toBe(false);
  });

  it('right ≥ 95% and no confident wrong one, over the items the labeller was sure of', () => {
    const sure = Array.from({ length: 19 }, () => ({
      label: label(),
      answer: answer('why_leaving'),
    }));
    const asked = { label: label(), answer: answer('why_company', false) };
    const unsure = { label: label({ unsure: true }), answer: answer('anything_else') };
    const cases = [...sure, asked, unsure];
    expect(metric(cases, 'right category')).toMatchObject({ hits: 19, total: 20, status: 'PASS' });
    expect(metric(cases, 'wrong and confident (would be used)')).toMatchObject({
      hits: 0,
      total: 20,
      status: 'PASS',
    });
    expect(metric(cases, 'unsure labels: right category')).toMatchObject({
      hits: 0,
      total: 1,
      status: 'REPORTED',
    });
  });

  it('one confident wrong category fails the run, however right the rest', () => {
    const cases = [
      ...Array.from({ length: 99 }, () => ({ label: label(), answer: answer('why_leaving') })),
      { label: label(), answer: answer('why_company', true) },
    ];
    expect(metric(cases, 'right category').status).toBe('PASS');
    expect(metric(cases, 'wrong and confident (would be used)').status).toBe('FAIL');
  });

  it('an item with no answer is wrong but never used', () => {
    const cases = [{ label: label(), answer: undefined }];
    expect(metric(cases, 'right category').hits).toBe(0);
    expect(metric(cases, 'wrong and confident (would be used)').hits).toBe(0);
  });

  it('reports each reuse rule on its own', () => {
    const cases = [
      { label: label(), answer: answer('why_leaving') },
      { label: label({ category: 'email' }), answer: answer('phone') },
    ];
    expect(metric(cases, 'right: reuse categories')).toMatchObject({ hits: 1, total: 1 });
    expect(metric(cases, 'right: profile categories')).toMatchObject({ hits: 0, total: 1 });
  });
});

describe('the tune set', () => {
  const tune = CategoryLabelFile.parse(
    JSON.parse(
      readFileSync(new URL('../../../../evals/categories/tune.json', import.meta.url), 'utf8'),
    ),
  );

  it('labels each question with a category on the list, or unknown', () => {
    for (const item of tune)
      expect(item.category === 'unknown' || categoryOf(item.category) !== null, item.id).toBe(true);
  });

  it('gives a sure item of a category with a subject the subjects that are right', () => {
    for (const item of tune.filter((i) => !i.unsure && categoryOf(i.category)?.subject))
      expect(item.subjects?.length, item.id).toBeGreaterThan(0);
  });

  it("holds none of the list's own examples, which the model is shown", () => {
    const examples = new Set(QUESTION_CATEGORIES.flatMap((c) => c.examples.map(questionKey)));
    for (const item of tune) expect(examples.has(questionKey(item.question)), item.id).toBe(false);
  });

  it('has 100 items or more the labeller was sure of', () => {
    expect(tune.filter((i) => !i.unsure).length).toBeGreaterThanOrEqual(100);
  });
});
