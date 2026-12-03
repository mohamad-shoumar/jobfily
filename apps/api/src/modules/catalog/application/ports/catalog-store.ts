import type { StoredTags } from '../../domain/tagger/stored-tags.js';
import type { BoardRegion, Ats } from '../../domain/taxonomy.js';
import type { PostingVerdict } from '../../domain/verdict.js';
import type { AiTagQueue } from './ai-tag-queue.js';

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
  firstSeen: Date;
}

/** What a posting's stored tags say about the model's read of it (see aiPassDone). */
export type AiPass = Pick<StoredTags, 'contentHash' | 'taggerVersion' | 'aiFallback'>;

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
   * Returns each saved posting's id by its external id.
   */
  save(boardId: string, postings: PostingToSave[], at: Date): Promise<Map<string, string>>;
  /** Sets closed_at on these postings and returns the ids of the jobs they belonged to. */
  close(postingIds: string[], at: Date): Promise<string[]>;
  /**
   * Sets one posting's verdict. A posting that is no longer a developer posting leaves its job (the
   * database refuses a job on a not_developer posting); returns that job's id, or null.
   */
  setVerdict(postingId: string, verdict: PostingVerdict, reason: string): Promise<string | null>;
  /**
   * Per board, the open postings first seen since `since` that the model `aiVersion` has not read
   * at their current content (no tags from it, or its call failed or waited on the cap), counted by
   * verdict; the board with the newest such posting first.
   */
  awaitingAiRead(since: Date, aiVersion: string): Promise<BoardAwaitingAiRead[]>;
}

export interface BoardAwaitingAiRead {
  boardId: string;
  newest: Date;
  developer: number;
  notDeveloper: number;
}

/** A posting as the AI tagger needs it: is it still the content it read, and what is stored. */
export interface PostingForTagging {
  id: string;
  contentHash: string;
  open: boolean;
  verdict: PostingVerdict;
  jobId: string | null;
  stored: StoredTags | null;
}

export interface PostingTagRepository {
  /** One posting and its stored tags; with `lock`, the posting row is held until the transaction ends. */
  forTagging(postingId: string, options?: { lock?: boolean }): Promise<PostingForTagging | null>;
  /** Inserts or replaces each posting's tags. */
  save(rows: { postingId: string; tags: StoredTags }[], at: Date): Promise<void>;
  /** For each of these postings that has stored tags: how the model read it. */
  aiPasses(postingIds: string[]): Promise<Map<string, AiPass>>;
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
  tags: PostingTagRepository;
  /** In a transaction, a queued job commits with the transaction's writes (ADR 003). */
  aiTagQueue: AiTagQueue;
}

/** The catalog's repositories, plus a transaction over all of them. */
export interface CatalogStore extends CatalogRepositories {
  transaction<T>(work: (repositories: CatalogRepositories) => Promise<T>): Promise<T>;
}
