import type { FormQuestion } from '@jobfily/shared';
import { jobIdOf } from '../../shortlist/domain/hidden-jobs.js';
import type { FillJobs } from './ports/fill-jobs.js';
import type { FormQuestionSource } from './ports/form-question-source.js';
import type { RunStore } from './ports/runs.js';

export type FormQuestions =
  | { kind: 'questions'; source: 'last_fill' | 'job_site'; questions: FormQuestion[] }
  /** `hint` says why, and what the user can do. */
  | { kind: 'unknown'; hint: string }
  | { kind: 'not_found' };

const HINTS = {
  closed: 'This job is closed, so its form can no longer be read.',
  busy: 'Other forms are being read right now: ask for this one again in a few seconds.',
  notRead:
    'The questions could not be read without opening the form. Running Autofill once on the job in Chrome reads them and keeps them.',
};

/**
 * What a job's application form asks: as the user's last Autofill saw it, else as the job site says
 * where it does. Nothing is guessed: without either, the questions are unknown.
 */
export class GetFormQuestions {
  constructor(
    private readonly runs: Pick<RunStore, 'questions'>,
    private readonly jobs: Pick<FillJobs, 'find'>,
    private readonly site: FormQuestionSource,
  ) {}

  async execute(userId: string, jobIdText: string): Promise<FormQuestions> {
    const jobId = jobIdOf(jobIdText);
    if (jobId === null) return { kind: 'not_found' };
    const seen = await this.runs.questions(userId, jobId);
    if (seen.length > 0) return { kind: 'questions', source: 'last_fill', questions: seen };
    const job = await this.jobs.find(jobId);
    if (!job) return { kind: 'not_found' };
    if (job.status === 'closed') return { kind: 'unknown', hint: HINTS.closed };
    const questions = await this.site.read(job, userId);
    if (questions === 'busy') return { kind: 'unknown', hint: HINTS.busy };
    return questions?.length
      ? { kind: 'questions', source: 'job_site', questions }
      : { kind: 'unknown', hint: HINTS.notRead };
  }
}
