import type { ShortlistCursor } from '../../domain/cursor.js';
import type { ShortlistFilters } from '../../domain/filters.js';
import type { ShortlistJobFacts } from '../../domain/judge.js';

/** One search over the open catalog: the filters, what ranks the rows, and where the page starts. */
export interface ShortlistSearch {
  /** Skills are canonical names; roles are never empty (data rule 8). */
  filters: ShortlistFilters;
  /** Your skills as a 320-character bit string (data rule 4). */
  skillBits: string;
  /** The start of "posted within N days", against each job's newest listing. */
  since: Date;
  /** Words to rank titles by, each with its weight: rarer words count more. */
  titleWords: { word: string; weight: number }[];
  /** The last row of the page before; null for the first page. */
  after: ShortlistCursor | null;
  /** Rows to return at most. */
  limit: number;
  /** Jobs never to return: a signed-in user's hidden ("not for me") jobs, read through userScoped. */
  excludeJobIds: string[];
}

/** A job on the shortlist, with what the list shows and the keys it is ranked by. */
export interface ShortlistRow extends ShortlistJobFacts {
  id: string;
  title: string;
  company: string;
  /** The link of the job's lead posting; null if it has no open posting. */
  url: string | null;
  excerpt: string | null;
  /** The earliest date a board gave for the opening. */
  postedAt: Date | null;
  rank: Omit<ShortlistCursor, 'id'>;
}

/**
 * The shortlist query (ADR 005): open jobs whose tags have no evidence against the filters and
 * whose newest listing is in the window, ranked by skills named, then title words, then newest,
 * then id, starting after `after`.
 */
export interface ShortlistCatalog {
  search(search: ShortlistSearch): Promise<ShortlistRow[]>;
}

/** How rare each title word is among open jobs (`title_word_weights`). */
export interface TitleWordWeights {
  /** The weights of these words; a word no open title holds has none. */
  weightsOf(words: string[]): Promise<Map<string, number>>;
  /** Computes every word's weight from the open jobs again, writing only what changed (data rule 3). */
  refresh(at: Date): Promise<{ written: number; removed: number }>;
}
