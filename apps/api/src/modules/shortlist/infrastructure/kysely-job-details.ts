import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { Arrangement, Level, Role } from '../../catalog/domain/taxonomy.js';
import type { JobDetail, JobDetails } from '../application/ports/job-details.js';
import { evidenceOf } from './kysely-shortlist.js';

interface Row {
  id: string;
  title: string;
  company: string;
  status: 'open' | 'closed';
  role: Role;
  level: Level | null;
  years_min: number | null;
  arrangement: Arrangement | null;
  countries: string[];
  skills: string[];
  evidence: unknown;
  url: string | null;
  description: string | null;
  posted_at: Date | null;
}

/** Jobs of the shared catalog on Postgres, one at a time. The link is the lead posting's, as on the shortlist. */
export class KyselyJobDetails implements JobDetails {
  constructor(private readonly db: Database) {}

  async find(jobId: string): Promise<JobDetail | null> {
    const { rows } = await sql<Row>`
      select j.id::text, j.title, c.name as company, j.status, j.role, j.level, j.years_min,
             j.arrangement, j.countries, j.skills, j.evidence, lead.url, j.description, j.posted_at
      from jobs j
      join companies c on c.id = j.company_id
      left join lateral (
        select p.url
        from postings p
        left join posting_tags t on t.posting_id = p.id
        where p.job_id = j.id and p.closed_at is null and p.verdict = 'developer'
        order by coalesce(t.ai_path is not null and t.ai_fallback is null, false) desc,
                 t.tagged_at desc nulls last, p.id
        limit 1) as lead on true
      where j.id = ${jobId}::bigint`.execute(this.db);
    const r = rows[0];
    if (!r) return null;
    return {
      id: r.id,
      title: r.title,
      company: r.company,
      status: r.status,
      role: r.role,
      level: r.level,
      yearsMin: r.years_min,
      arrangement: r.arrangement,
      countries: r.countries,
      skills: r.skills,
      evidence: evidenceOf(r.evidence),
      url: r.url,
      description: r.description,
      postedAt: r.posted_at,
    };
  }
}
