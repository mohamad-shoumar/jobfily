import { describe, expect, it } from 'vitest';
import { GetJob } from './get-job.js';
import type { JobDetail, JobDetails } from './ports/job-details.js';

const JOB: JobDetail = {
  id: '42',
  title: 'Backend Engineer',
  company: 'calder',
  status: 'open',
  role: 'backend',
  level: null,
  yearsMin: null,
  arrangement: 'remote',
  countries: [],
  skills: ['go'],
  evidence: { role: 'Backend Engineer', arrangement: 'Remote', skills: { go: 'Go' } },
  url: 'https://jobs.ashbyhq.com/calder/x',
  description: 'We build things in Go.',
  postedAt: null,
};

/** The catalog with one job, recording which ids were asked for. */
class OneJob implements JobDetails {
  asked: string[] = [];
  async find(jobId: string) {
    this.asked.push(jobId);
    return jobId === JOB.id ? JOB : null;
  }
}

describe('one job of the catalog (get_job)', () => {
  it('a job id in digits finds the job', async () => {
    expect(await new GetJob(new OneJob()).execute('42')).toEqual({ kind: 'found', job: JOB });
  });

  it('an id that is no job, or not an id at all, is not found, and nothing is asked for a malformed one', async () => {
    const catalog = new OneJob();
    const get = new GetJob(catalog);
    expect(await get.execute('43')).toEqual({ kind: 'not_found' });
    for (const id of ['', 'abc', '-1', '1.5', '0', '99999999999999999999'])
      expect(await get.execute(id), id).toEqual({ kind: 'not_found' });
    expect(catalog.asked).toEqual(['43']);
  });
});
