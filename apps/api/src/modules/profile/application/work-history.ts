import { EducationEntry, WorkEntry, type WorkHistory } from '@jobfily/shared';
import type { Clock } from '../../../shared/clock.js';
import { unstorableText } from '../../../shared/stored-text.js';
import type { WorkHistoryStore } from './ports/work-histories.js';

/**
 * The jobs and schools application forms ask for. The user edits them, or their assistant fills them
 * in from their CV; nothing is guessed. Every use case takes the user id first (data rule 7).
 */

export interface WorkHistoryView extends WorkHistory {
  /** When it was last saved; null when it never was. */
  updatedAt: Date | null;
}

/** The entries that still fit the contract; one that no longer does is left out, not an error. */
function fitting<T>(
  entry: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  saved: readonly unknown[],
): T[] {
  return saved.flatMap((value) => {
    const parsed = entry.safeParse(value);
    return parsed.success ? [parsed.data] : [];
  });
}

export class GetWorkHistory {
  constructor(private readonly histories: WorkHistoryStore) {}

  async execute(userId: string): Promise<WorkHistoryView> {
    const saved = await this.histories.find(userId);
    return {
      work: fitting(WorkEntry, saved?.work ?? []),
      education: fitting(EducationEntry, saved?.education ?? []),
      updatedAt: saved?.updatedAt ?? null,
    };
  }
}

/** The most text the `work` column takes, in characters of JSON (migration 0018). */
export const MAX_WORK_TEXT = 262_144;

/** Postgres writes jsonb with a space after each colon and comma; indented JSON is never shorter. */
const tooLong = (list: readonly unknown[]): boolean =>
  JSON.stringify(list, null, 1).length > MAX_WORK_TEXT;

/**
 * Replaces the whole history. It comes checked against packages/shared WorkHistory; what the
 * database could not keep is refused here, one line per problem naming its field, and nothing is
 * saved.
 */
export class SaveWorkHistory {
  constructor(
    private readonly histories: WorkHistoryStore,
    private readonly clock: Clock,
  ) {}

  async execute(
    userId: string,
    { work, education }: WorkHistory,
  ): Promise<WorkHistoryView | { refused: string[] }> {
    const refused = [
      ...unstorableText(work, 'work'),
      ...unstorableText(education, 'education'),
    ].map((path) => `${path}: a character that cannot be saved`);
    if (refused.length === 0 && tooLong(work)) refused.push('work: too much text');
    if (refused.length > 0) return { refused };
    const updatedAt = this.clock.now();
    await this.histories.save(userId, { work, education, updatedAt });
    return { work, education, updatedAt };
  }
}
