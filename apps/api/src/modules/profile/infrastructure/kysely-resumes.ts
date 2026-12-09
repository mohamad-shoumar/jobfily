import type { Database } from '../../../database/database.js';
import { userScoped } from '../../../database/user-scope.js';
import { isUuid } from '../../identity/infrastructure/uuid.js';
import type { ResumeFile, ResumeInfo, ResumeStore } from '../application/ports/resumes.js';

/** The columns of a CV's details: never `content`, so reading them never loads the PDF. */
const INFO = ['file_name', 'size_bytes', 'uploaded_at'] as const;

const info = (r: { file_name: string; size_bytes: number; uploaded_at: Date }): ResumeInfo => ({
  fileName: r.file_name,
  sizeBytes: r.size_bytes,
  uploadedAt: r.uploaded_at,
});

/** A user's one CV (data rule 7): every query runs through the user-scope guard. */
export class KyselyResumes implements ResumeStore {
  private readonly db: Database;

  constructor(db: Database) {
    this.db = userScoped(db);
  }

  async info(userId: string): Promise<ResumeInfo | null> {
    if (!isUuid(userId)) return null;
    const row = await this.db
      .selectFrom('resumes')
      .select(INFO)
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? info(row) : null;
  }

  async file(userId: string): Promise<ResumeFile | null> {
    if (!isUuid(userId)) return null;
    const row = await this.db
      .selectFrom('resumes')
      .select([...INFO, 'sha256', 'content'])
      .where('user_id', '=', userId)
      .executeTakeFirst();
    return row ? { ...info(row), sha256: row.sha256, content: row.content } : null;
  }

  async save(userId: string, file: ResumeFile): Promise<ResumeInfo> {
    if (!isUuid(userId)) throw new Error('not a user id');
    const values = {
      file_name: file.fileName,
      size_bytes: file.sizeBytes,
      sha256: file.sha256,
      content: file.content,
      uploaded_at: file.uploadedAt,
    };
    const row = await this.db
      .insertInto('resumes')
      .values({ user_id: userId, ...values })
      .onConflict((oc) => oc.column('user_id').doUpdateSet(values))
      .returning(INFO)
      .executeTakeFirstOrThrow();
    return info(row);
  }

  async delete(userId: string): Promise<void> {
    if (!isUuid(userId)) return;
    await this.db.deleteFrom('resumes').where('user_id', '=', userId).execute();
  }
}
