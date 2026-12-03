import type { Database } from '../../../database/database.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type { HiddenJob, HiddenJobs, JobHide } from '../application/ports/hidden-jobs.js';

/**
 * The jobs a user marked "not for me" (data rule 7): every query runs through the user-scope guard.
 * Job ids come checked from the use case (domain/hidden-jobs.ts `jobIdOf`).
 */
export class KyselyHiddenJobs implements HiddenJobs {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async hide(userId: string, jobId: string, hide: JobHide, at: Date): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const job = await this.db
      .selectFrom('jobs')
      .select('id')
      .where('id', '=', jobId)
      .executeTakeFirst();
    if (!job) return false;
    // Hidden again: the reason and note change only when they differ (data rule 3), and the row keeps
    // when it was first hidden.
    await this.db
      .insertInto('hidden_jobs')
      .values({
        user_id: userId,
        job_id: jobId,
        reason: hide.reason,
        note: hide.note,
        created_at: at,
      })
      .onConflict((oc) =>
        oc
          .columns(['user_id', 'job_id'])
          .doUpdateSet((eb) => ({
            reason: eb.ref('excluded.reason'),
            note: eb.ref('excluded.note'),
          }))
          .where((eb) =>
            eb.or([
              eb('hidden_jobs.reason', '<>', eb.ref('excluded.reason')),
              eb('hidden_jobs.note', 'is distinct from', eb.ref('excluded.note')),
            ]),
          ),
      )
      .execute();
    return true;
  }

  async unhide(userId: string, jobId: string): Promise<boolean> {
    if (!isUuid(userId)) return false;
    const row = await this.db
      .deleteFrom('hidden_jobs')
      .where('user_id', '=', userId)
      .where('job_id', '=', jobId)
      .returning('job_id')
      .executeTakeFirst();
    return row !== undefined;
  }

  async list(userId: string): Promise<HiddenJob[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.db
      .selectFrom('hidden_jobs as h')
      .innerJoin('jobs as j', 'j.id', 'h.job_id')
      .innerJoin('companies as c', 'c.id', 'j.company_id')
      .select(['h.job_id', 'j.title', 'c.name', 'h.reason', 'h.note', 'h.created_at'])
      .where('h.user_id', '=', userId)
      .orderBy('h.created_at', 'desc')
      .orderBy('h.job_id', 'desc')
      .execute();
    return rows.map((r) => ({
      jobId: r.job_id,
      title: r.title,
      company: r.name,
      reason: r.reason,
      note: r.note,
      hiddenAt: r.created_at,
    }));
  }

  async jobIds(userId: string): Promise<string[]> {
    if (!isUuid(userId)) return [];
    const rows = await this.db
      .selectFrom('hidden_jobs')
      .select('job_id')
      .where('user_id', '=', userId)
      .execute();
    return rows.map((r) => r.job_id);
  }
}
