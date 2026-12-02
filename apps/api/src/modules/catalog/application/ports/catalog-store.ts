import type { BoardRegion, Ats } from '../../domain/taxonomy.js';
import type { PostingVerdict } from '../../domain/verdict.js';

/** A board as the fetch needs it. */
export interface BoardToFetch {
  id: string;
  ats: Ats;
  slug: string;
  region: BoardRegion;
}

export interface BoardRepository {
  get(boardId: string): Promise<BoardToFetch | null>;
  /** Ids of the boards the daily fetch reads (state 'active'), the longest unfetched first. */
  activeIds(): Promise<string[]>;
  /** Holds the board row until the transaction ends, so two fetches of one board take turns. */
  lockForFetch(boardId: string): Promise<void>;
  /** Records a successful fetch, once per board (data rule 3: no last_seen on each posting). */
  markFetched(boardId: string, at: Date): Promise<void>;
}

/** An open posting as stored: just enough to tell unchanged from changed from gone. */
export interface StoredPosting {
  id: string;
  externalId: string;
  contentHash: string;
  jobId: string | null;
}

/** A new or changed posting, judged again. */
export interface PostingToSave {
  externalId: string;
  url: string;
  contentHash: string;
  verdict: PostingVerdict;
  verdictReason: string;
}

export interface PostingRepository {
  /** Every open posting of one board, in one query. */
  openOnBoard(boardId: string): Promise<StoredPosting[]>;
  /**
   * Inserts new postings and rewrites changed ones, in batches. A posting saved here is open; it
   * keeps its job only while it was open and is still a developer posting (a closed posting listed
   * again, or one now not_developer, has no job until the attach step decides).
   */
  save(boardId: string, postings: PostingToSave[], at: Date): Promise<void>;
  /** Sets closed_at on these postings and returns the ids of the jobs they belonged to. */
  close(postingIds: string[], at: Date): Promise<string[]>;
}

export interface JobRepository {
  /**
   * Closes each of these jobs that has no open posting left on any board, and deletes its
   * description and excerpt (retention rule: company, title, link, tags and dates stay).
   * Returns how many closed.
   */
  closeWhereNoOpenPosting(jobIds: string[], at: Date): Promise<number>;
}

export interface CatalogRepositories {
  boards: BoardRepository;
  postings: PostingRepository;
  jobs: JobRepository;
}

/** The catalog's repositories, plus a transaction over all of them. */
export interface CatalogStore extends CatalogRepositories {
  transaction<T>(work: (repositories: CatalogRepositories) => Promise<T>): Promise<T>;
}
