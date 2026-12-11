import type { Database } from '../../../database/database.js';
import { holdUser } from '../../../database/hold-user.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type { HiddenJob, HiddenJobs } from '../application/ports/hidden-jobs.js';

/**
 * The jobs a user marked "not for me" (data rule 7): every query runs through the user-scope guard.
 * Job ids come checked from the use case (domain/hidden-jobs.ts `jobIdOf`).
 */
export class KyselyHiddenJobs implements HiddenJobs {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async hide(userId: string, jobId: string, at: Date): Promise<boolean> {
    if (!isUuid(userId)) return false;
    return this.db.transaction().execute(async (trx) => {
      const job = await trx
        .selectFrom('jobs')
        .select('id')
        .where('id', '=', jobId)
        .executeTakeFirst();
      // The user's row is held, as saving a card does (KyselyApplications.save): a hide and a save
      // at the same moment take turns, so a hidden job never keeps a saved card.
      if (!job || !(await holdUser(trx, userId))) return false;
      // Hidden again: nothing is written (data rule 3), so the row keeps when it was first hidden.
      await trx
        .insertInto('hidden_jobs')
        .values({ user_id: userId, job_id: jobId, created_at: at })
        .onConflict((oc) => oc.columns(['user_id', 'job_id']).doNothing())
        .execute();
      await trx
        .deleteFrom('applications')
        .where('user_id', '=', userId)
        .where('job_id', '=', jobId)
        .where('stage', '=', 'saved')
        .execute();
      return true;
    });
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
      .select(['h.job_id', 'j.title', 'c.name', 'h.created_at'])
      .where('h.user_id', '=', userId)
      .orderBy('h.created_at', 'desc')
      .orderBy('h.job_id', 'desc')
      .execute();
    return rows.map((r) => ({
      jobId: r.job_id,
      title: r.title,
      company: r.name,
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
