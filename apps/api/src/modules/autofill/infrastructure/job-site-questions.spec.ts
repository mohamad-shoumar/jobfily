import { readFileSync } from 'node:fs';
import { FormQuestion } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import { HttpStatusError } from '../../catalog/infrastructure/http/fetch-http-client.js';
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

/** Reads a job's questions from a site that answers with `answer`; the addresses asked. */
async function read(of: FillJob, answer: () => unknown) {
  const asked: string[] = [];
  const source = new JobSiteQuestions({
    getJson: async (url) => {
      asked.push(url);
      return answer();
    },
  });
  return { questions: await source.read(of), asked };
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

  it('asks for a few forms at a time and gives the rest none, so no one waits in a long queue', async () => {
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let asked = 0;
    const source = new JobSiteQuestions({
      getJson: async () => {
        asked += 1;
        await held;
        return { questions: [] };
      },
    });
    const all = Array.from({ length: 8 }, () => source.read(job('greenhouse', 'x', '1')));
    expect(await all[7]).toBeNull();
    release();
    await Promise.all(all);
    expect(asked).toBe(5);
    await source.read(job('greenhouse', 'x', '1'));
    expect(asked).toBe(6);
  });
});
