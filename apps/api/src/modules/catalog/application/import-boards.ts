import { parseBoardList, type RejectedRow } from '../domain/board-list.js';
import type { BoardImportStore } from './ports/board-import.js';

export type BoardImport =
  | {
      ok: true;
      /** Boards the file listed that could be read. */
      read: number;
      /** Boards added now. */
      added: number;
      /** Boards already stored, left as they are. */
      existing: number;
      /** Lines refused, with why. */
      rejected: RejectedRow[];
    }
  /** The file could not be read as a board list (its header); nothing was loaded. */
  | { ok: false; reason: string };

/**
 * Loads a list of real boards (`ats,slug,company`, and optionally `region`) into the catalog. Bad lines are refused with their
 * line number and reason, and the rest load. Safe to run again: a board already stored is never
 * added twice, changed, deactivated or deleted.
 */
export class ImportBoards {
  constructor(private readonly store: BoardImportStore) {}

  async execute(text: string): Promise<BoardImport> {
    const list = parseBoardList(text);
    if (!list.ok) return list;
    const added = await this.store.addMissing(
      list.rows.map(({ ats, slug, company, region }) => ({ ats, slug, company, region })),
    );
    return {
      ok: true,
      read: list.rows.length,
      added,
      existing: list.rows.length - added,
      rejected: list.rejected,
    };
  }
}
