import type { Ats } from '../../domain/taxonomy.js';

export interface BoardToAdd {
  ats: Ats;
  slug: string;
  company: string;
}

/** Port: where a board list is loaded. */
export interface BoardImportStore {
  /**
   * Adds each board not stored yet, as active, so the daily fetch reads it; its company is the
   * company of that exact name already stored (the oldest), else a new one. A board already stored is
   * left exactly as it is, whatever its state. Two loads at once take turns. Returns how many were added.
   */
  addMissing(boards: BoardToAdd[]): Promise<number>;
}
