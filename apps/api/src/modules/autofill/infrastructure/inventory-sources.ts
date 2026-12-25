import { FormQuestion } from '@jobfily/shared';
import type { Database } from '../../../database/database.js';
import type { FillJob } from '../application/ports/fill-jobs.js';

/**
 * The questions users' last fills saw (autofill_runs.questions): the employers' words only, read
 * across all users without who saw them, for the shared inventory. A maintenance command's read,
 * like the daily clean-up's: it never returns a user id or an answer.
 */
export async function runQuestions(db: Database): Promise<FormQuestion[]> {
  const rows = await db.selectFrom('autofill_runs').select('questions').execute();
  return rows.flatMap((row) =>
    row.questions.flatMap((entry) => {
      const parsed = FormQuestion.safeParse(entry);
      return parsed.success ? [parsed.data] : [];
    }),
  );
}

/** The job sites whose public addresses say what a form asks (job-site-questions.ts). */
const DESCRIBED = ['greenhouse', 'workable'] as const;

/**
 * Up to `limit` open developer postings on Greenhouse and Workable, the newest of each board, the
 * boards with the newest first: one form per board, since a board's forms mostly ask the same.
 */
export async function openSiteJobs(db: Database, limit: number): Promise<FillJob[]> {
  if (limit <= 0) return [];
  const rows = await db
    .selectFrom((eb) =>
      eb
        .selectFrom('postings as p')
        .innerJoin('boards as b', 'b.id', 'p.board_id')
        .innerJoin('jobs as j', 'j.id', 'p.job_id')
        .innerJoin('companies as c', 'c.id', 'j.company_id')
        .distinctOn('b.id')
        .select(['j.id', 'j.title', 'j.countries', 'c.name as company'])
        .select(['p.url', 'p.external_id', 'p.first_seen', 'b.ats', 'b.slug', 'b.id as board_id'])
        .where('p.closed_at', 'is', null)
        .where('p.verdict', '=', 'developer')
        .where('b.ats', 'in', DESCRIBED)
        .orderBy('b.id')
        .orderBy('p.first_seen', 'desc')
        .as('newest'),
    )
    .selectAll()
    .orderBy('first_seen', 'desc')
    .limit(limit)
    .execute();
  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    company: row.company,
    countries: row.countries,
    status: 'open',
    ats: row.ats,
    boardSlug: row.slug,
    externalId: row.external_id,
    url: row.url,
  }));
}
