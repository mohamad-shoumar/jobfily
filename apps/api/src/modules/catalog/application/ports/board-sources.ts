import type { Ats, BoardRegion } from '../../domain/taxonomy.js';
import type { BoardSource } from './board-source.js';

/** Port: the adapter that reads one board, chosen by its ATS and where it is hosted. */
export interface BoardSources {
  for(board: { ats: Ats; region: BoardRegion }): BoardSource;
}
