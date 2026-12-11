import { readFileSync } from 'node:fs';
import { FormQuestion } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { HttpStatusError } from '../../catalog/infrastructure/http/fetch-http-client.js';
import { systemClock } from '../../../shared/clock.js';
import type { FillJob } from '../application/ports/fill-jobs.js';
import { JobSiteQuestions } from './job-site-questions.js';

/** A real reply of a job site, trimmed; `_source` says which board and posting. */
const reply = (name: string): unknown =>
  (
    JSON.parse(readFileSync(new URL(`./__fixtures__/${name}.json`, import.meta.url), 'utf8')) as {
      reply: unknown;
    }
  ).reply;

const job = (ats: FillJob['ats'], boardSlug: string, externalId: string): FillJob => ({
  id: '7',
  title: 'Engineer',
  company: 'Example Labs',
  countries: [],
  status: 'open',
  ats,
  boardSlug,
  externalId,
  url: 'https://jobs.example.com/7',
});

/** The questions read; a test of the form itself is never told to come back. */
function formOf(questions: FormQuestion[] | 'busy' | null): FormQuestion[] | null {
  if (questions === 'busy') throw new Error('busy');
  return questions;
}

/** Reads a job's questions from a site that answers with `answer`; the addresses asked. */
async function read(of: FillJob, answer: () => unknown) {
  const asked: string[] = [];
  const source = new JobSiteQuestions(
    {
      getJson: async (url) => {
        asked.push(url);
        return answer();
      },
    },
    systemClock,
  );
  return { questions: formOf(await source.read(of, 'sam')), asked };
}
/** "kind* question [options]", * for required: the whole form on one screen. */
const lines = (questions: FormQuestion[] | null) =>
  questions!.map(
    (q) =>
      `${q.kind}${q.required ? '*' : ''} ${q.question}${q.options.length > 0 ? ` [${q.options.join(' | ')}]` : ''}`,
  );

describe("a form's questions as the job site's public address gives them", () => {
  it('Greenhouse: text, files, choices, city and the voluntary survey (monzo)', async () => {
    const { questions, asked } = await read(job('greenhouse', 'monzo', '6635595'), () =>
      reply('greenhouse-monzo-6635595'),
    );
    expect(asked).toEqual([
      'https://boards-api.greenhouse.io/v1/boards/monzo/jobs/6635595?questions=true',
    ]);
    const all = lines(questions);
    expect(all.slice(0, 6)).toEqual([
      'text* First Name',
      'text* Last Name',
      'text* Email',
      'text* Phone',
      'file* Resume/CV',
      'long_text* What attracted you to Monzo?',
    ]);
    expect(all).toContain(
      'choice* Where would you like to be based? [London | UK - Outside London area]',
    );
    expect(all).toContain('yes_no* Are you a US person? [Yes | No]');
    expect(all).toContain('text* Location');
    expect(all.join('\n')).not.toMatch(/Longitude|Latitude/);
    expect(all.filter((l) => l.startsWith('multi_choice '))).toHaveLength(6);
    expect(all.find((l) => l.startsWith('choice Gender'))).toMatch(/\[.*\|.*\|.*\]/);
    expect(questions).toHaveLength(13 + 1 + 6 + 3);
  });

  it('Greenhouse: a form with no city and no survey (dropbox)', async () => {
    const { questions } = await read(job('greenhouse', 'dropbox', '7172701'), () =>
      reply('greenhouse-dropbox-7172701'),
    );
    expect(questions).toHaveLength(20);
    expect(lines(questions)).toContain('yes_no* Do you live in Mexico? [Yes | No]');
    expect(lines(questions)).toContain('file Cover Letter');
  });

  it('Workable: every kind it has (zaincash-jordan)', async () => {
    const { questions, asked } = await read(job('workable', 'zaincash-jordan', '60701BDEB3'), () =>
      reply('workable-zaincash-jordan-60701BDEB3'),
    );
    expect(asked).toEqual(['https://apply.workable.com/api/v1/jobs/60701BDEB3/form']);
    const all = lines(questions);
    for (const line of [
      'text* First name',
      'text* Phone',
      'file Photo',
      'file* Resume',
      'long_text Cover letter',
      'yes_no* Are you legally authorized to work in Jordan? [Yes | No]',
      'multi_choice* Which CI/CD tools have you worked with? [GitHub Actions | GitLab CI | Jenkins]',
      'choice* How would you rate your experience with React Native? [Beginner | Intermediate | Advanced]',
      'number* What is your current salary (JOD)?',
    ])
      expect(all).toContain(line);
    // The lists of jobs and schools come from the work history, not from an answer.
    expect(all.join('\n')).not.toMatch(/Education|Experience$/m);
  });

  it('Workable: dates (inbox-business-technologies), and a consent box with no question (adaptera)', async () => {
    const dated = await read(job('workable', 'inbox-business-technologies', '2B87513646'), () =>
      reply('workable-inbox-business-technologies-2B87513646'),
    );
    expect(lines(dated.questions)).toContain("date* Bachlelor's degree completion Date");
    const consent = await read(job('workable', 'adaptera', '3A88CA9155'), () =>
      reply('workable-adaptera-3A88CA9155'),
    );
    expect(lines(consent.questions).at(-1)).toBe('yes_no* Are you fluent in Greek? [Yes | No]');
  });

  it('every question read fits the contract', async () => {
    for (const [of, name] of [
      [job('greenhouse', 'monzo', '1'), 'greenhouse-monzo-6635595'],
      [job('greenhouse', 'dropbox', '1'), 'greenhouse-dropbox-7172701'],
      [job('workable', 'x', '1'), 'workable-zaincash-jordan-60701BDEB3'],
      [job('workable', 'x', '1'), 'workable-inbox-business-technologies-2B87513646'],
    ] as const)
      for (const question of (await read(of, () => reply(name))).questions!)
        expect(FormQuestion.parse(question)).toEqual(question);
  });

  it('a longer form than the contract takes is cut to fit, never an error', async () => {
    const values = Array.from({ length: 400 }, (_, i) => ({ label: `${i} `.padEnd(400, 'x') }));
    const question = (label: string) => ({
      label,
      required: true,
      fields: [{ name: 'q', type: 'multi_value_single_select', values }],
    });
    const { questions } = await read(job('greenhouse', 'x', '1'), () => ({
      questions: [question(' '), ...Array.from({ length: 250 }, () => question('y'.repeat(1200)))],
    }));
    expect(questions).toHaveLength(200);
    for (const q of questions!.slice(0, 2)) expect(FormQuestion.parse(q)).toEqual(q);
  });

  it('Ashby and Lever are never asked: the first forbids it, the second has no such address', async () => {
    for (const ats of ['ashby', 'lever'] as const) {
      const { questions, asked } = await read(job(ats, 'examplelabs', 'abc'), () => ({}));
      expect(questions).toBeNull();
      expect(asked).toEqual([]);
    }
  });

  it('an id or a board name is one part of the address, whatever it holds', async () => {
    const { asked } = await read(job('greenhouse', '../x', '1?a=b'), () => ({ questions: [] }));
    expect(asked).toEqual([
      'https://boards-api.greenhouse.io/v1/boards/..%2Fx/jobs/1%3Fa%3Db?questions=true',
    ]);
  });

  it('a site that fails, or answers something else, gives none', async () => {
    const gone = () => {
      throw new HttpStatusError(404, 'https://boards-api.greenhouse.io/v1/boards/x/jobs/1');
    };
    for (const answer of [gone, () => null, () => ({ error: 'no' }), () => 'html', () => [1]])
      for (const ats of ['greenhouse', 'workable'] as const)
        expect((await read(job(ats, 'x', '1'), answer)).questions).toBeNull();
  });

  describe('many at once', () => {
    /** A site that answers when told to; `asked` is every address it was asked for. */
    const slowSite = (now: () => Date = () => new Date('2026-12-11T09:00:00Z')) => {
      const asked: string[] = [];
      const waiting: (() => void)[] = [];
      const source = new JobSiteQuestions(
        {
          getJson: async (url) => {
            asked.push(url);
            await new Promise<void>((resolve) => waiting.push(resolve));
            return { questions: [] };
          },
        },
        { now },
      );
      const read = (id: string, user: string) =>
        source.read({ ...job('greenhouse', 'x', id), id }, user);
      const answer = () => waiting.splice(0).forEach((resolve) => resolve());
      return { asked, read, answer };
    };

    it('one form asked for by many is asked of the site once, and kept for ten minutes', async () => {
      let at = new Date('2026-12-11T09:00:00Z');
      const { asked, read, answer } = slowSite(() => at);
      const all = ['sam', 'alex', 'kim'].map((user) => read('1', user));
      answer();
      expect(await Promise.all(all)).toEqual([[], [], []]);
      at = new Date('2026-12-11T09:09:59Z');
      expect(await read('1', 'sam')).toEqual([]);
      expect(asked).toHaveLength(1);
      at = new Date('2026-12-11T09:10:00Z');
      const again = read('1', 'sam');
      answer();
      await again;
      expect(asked).toHaveLength(2);
    });

    it('a user has one form read at a time, and may ask for another after', async () => {
      const { asked, read, answer } = slowSite();
      const first = read('1', 'sam');
      expect(await read('2', 'sam')).toBe('busy');
      const other = read('3', 'alex');
      answer();
      await Promise.all([first, other]);
      const next = read('2', 'sam');
      answer();
      expect(await next).toEqual([]);
      expect(asked).toHaveLength(3);
    });

    it('five forms are read at a time, and the rest are busy, so no one waits in a long queue', async () => {
      const { asked, read, answer } = slowSite();
      const all = Array.from({ length: 8 }, (_, i) => read(`${i}`, `user ${i}`));
      expect(await all[7]).toBe('busy');
      answer();
      await Promise.all(all);
      expect(asked).toHaveLength(5);
    });
  });
});
