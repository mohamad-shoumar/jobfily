import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Field, Meaning } from '../form/types';
import { answerFor } from './index';
import { NOTHING, TODAY, fieldOf, planFor, short } from './made-up';

/**
 * The questions of about 130 real application forms on Greenhouse, Lever, Ashby and Workable, read
 * 2026-12-11, with what the made-up applicant's answer to each must be (`want`, written by hand; null
 * is a question left for the user). `times`: how often it was asked for jobs in the same countries.
 * `options` are the form's own; Greenhouse's longest lists are cut to 12.
 */
interface Asked {
  site: string;
  board: string;
  countries: string[];
  question: string;
  kind: Field['kind'];
  required: boolean;
  options?: string[];
  meaning?: Meaning;
  row?: ['work' | 'education', number];
  section?: string;
  times: number;
  want: ReturnType<typeof short>;
}

const ASKED: Asked[] = readFileSync(
  new URL('__fixtures__/questions.jsonl', import.meta.url),
  'utf8',
)
  .trim()
  .split('\n')
  .map((line) => JSON.parse(line) as Asked);

/** Company names that differ from the board's. */
const NAMES: Record<string, string> = { 'petra-labs': 'Petra Labs' };

const field = (asked: Asked) =>
  fieldOf(asked.question, asked.kind, asked.options ?? [], {
    required: asked.required,
    meaning: asked.meaning ?? null,
    row: asked.row ? { list: asked.row[0], index: asked.row[1] } : null,
    section: asked.section ?? null,
  });
const plan = (asked: Asked, changes: Parameters<typeof planFor>[0] = {}) =>
  planFor({
    countries: asked.countries,
    company: NAMES[asked.board] ?? asked.board,
    ...changes,
  });
const say = (asked: Asked, value: unknown) =>
  `${asked.site}/${asked.board} "${asked.question.slice(0, 160)}" → ${JSON.stringify(value)}`;

/** Questions the profile does answer, but whose wording is not worth a rule of its own. */
const COULD_BE_ANSWERED =
  /^(?:indicate your official address|social network and web links|public links|bachelor's degree title|graduating university|what is your area of study|which continent|existing work visa|which of the following best describes your right to work)/i;

describe('the questions of real forms', () => {
  it('each gets the answer it should, or is left for the user', () => {
    const wrong = ASKED.flatMap((asked) => {
      const got = short(answerFor(field(asked), asked.options ?? [], plan(asked), TODAY)?.answer);
      return JSON.stringify(got) === JSON.stringify(asked.want)
        ? []
        : [`${say(asked, got)}, should be ${JSON.stringify(asked.want)}`];
    });
    expect(wrong).toEqual([]);
  });

  it('most are answered, and those left are left on purpose', () => {
    const count = (some: (asked: Asked) => boolean) =>
      ASKED.filter(some).reduce((sum, asked) => sum + asked.times, 0);
    const all = count(() => true);
    const answered = count((asked) => asked.want !== null);
    const missed = count(
      (asked) => asked.want === null && COULD_BE_ANSWERED.test(asked.question.trim()),
    );
    expect(all).toBeGreaterThan(2000);
    expect(answered / all).toBeGreaterThan(0.64);
    expect(missed / all).toBeLessThan(0.01);
  });

  it('a user who told us nothing gets nothing filled in', () => {
    const filled = ASKED.flatMap((asked) => {
      const job = { ...NOTHING.job, countries: asked.countries };
      const got = answerFor(field(asked), asked.options ?? [], { ...NOTHING, job }, TODAY);
      return got ? [say(asked, got)] : [];
    });
    expect(filled).toEqual([]);
  });

  it('options are always chosen from the question’s own, word for word', () => {
    const invented = ASKED.flatMap((asked) => {
      const answer = answerFor(field(asked), asked.options ?? [], plan(asked), TODAY)?.answer;
      const chosen = answer?.kind === 'options' ? answer.options : [];
      return chosen.every((option) => asked.options?.includes(option)) ? [] : [say(asked, chosen)];
    });
    expect(invented).toEqual([]);
  });

  it('the lowest pay the user would take is never told', () => {
    const pay = { currency: 'GBP', period: 'year', ask: 65000, floor: 41234, current: 43210 };
    const told = ASKED.flatMap((asked) => {
      const answers = { pay: pay as { currency: string; period: 'year' } & typeof pay };
      const got = JSON.stringify(
        answerFor(field(asked), asked.options ?? [], plan(asked, { answers }), TODAY),
      );
      return /41234/.test(got) || (/43210/.test(got) && !/current|last/i.test(asked.question))
        ? [say(asked, got)]
        : [];
    });
    expect(told).toEqual([]);
  });
});
