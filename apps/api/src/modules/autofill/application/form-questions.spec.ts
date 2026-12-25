import type { FormQuestion } from '@jobfily/shared';
import { describe, expect, it } from 'vitest';
import type { FillJob } from './ports/fill-jobs.js';
import { GetFormQuestions } from './form-questions.js';

const VISA: FormQuestion = {
  question: 'Will you need a visa?',
  kind: 'yes_no',
  required: true,
  options: ['Yes', 'No'],
};
const JOB: FillJob = {
  id: '7',
  title: 'Engineer',
  company: 'Example Labs',
  countries: [],
  status: 'open',
  ats: 'greenhouse',
  boardSlug: 'examplelabs',
  externalId: '123',
  url: 'https://job-boards.greenhouse.io/examplelabs/jobs/123',
};

function ask(have: {
  lastFill?: FormQuestion[];
  job?: FillJob | null;
  site?: FormQuestion[] | 'busy' | null;
}) {
  const asked: FillJob[] = [];
  const use = new GetFormQuestions(
    { questions: async (userId) => (userId === 'sam' ? (have.lastFill ?? []) : []) },
    { find: async () => (have.job === undefined ? JOB : have.job) },
    {
      read: async (job) => {
        asked.push(job);
        return have.site ?? null;
      },
    },
  );
  return { asked, get: (jobId = '7', userId = 'sam') => use.execute(userId, jobId) };
}

describe("a form's questions, without opening the form", () => {
  it('come from the last fill when there was one, and the job site is not asked', async () => {
    const { asked, get } = ask({ lastFill: [VISA] });
    expect(await get()).toEqual({ kind: 'questions', source: 'last_fill', questions: [VISA] });
    expect(asked).toEqual([]);
    // Another user's fill is not theirs to read.
    expect((await get('7', 'alex')).kind).toBe('unknown');
  });

  it('else from the job site', async () => {
    const { asked, get } = ask({ site: [VISA] });
    expect(await get()).toEqual({ kind: 'questions', source: 'job_site', questions: [VISA] });
    expect(asked).toEqual([JOB]);
  });

  it('else are unknown, with what to do: Autofill reads them', async () => {
    const result = await ask({ site: null }).get();
    expect(result).toMatchObject({ kind: 'unknown' });
    expect((result as { hint: string }).hint).toMatch(/Autofill once/);
    expect(await ask({ site: [] }).get()).toEqual(result);
  });

  it('are unknown for now when too many forms are being read, which the hint says', async () => {
    const { get } = ask({ site: 'busy' });
    const result = await get();
    expect(result).toMatchObject({ kind: 'unknown' });
    expect((result as { hint: string }).hint).toMatch(/again in a few seconds/);
  });

  it('a closed job has no form to ask about', async () => {
    const { asked, get } = ask({ job: { ...JOB, status: 'closed' }, site: [VISA] });
    const result = await get();
    expect(result).toMatchObject({ kind: 'unknown' });
    expect((result as { hint: string }).hint).toMatch(/closed/);
    expect(asked).toEqual([]);
  });

  it('a job that does not exist, or an id that is none, is not found', async () => {
    expect(await ask({ job: null }).get()).toEqual({ kind: 'not_found' });
    expect(await ask({ lastFill: [VISA] }).get('7; drop')).toEqual({ kind: 'not_found' });
  });
});
