import type { OpeningPrint } from '../../domain/dedup/same-opening.js';
import type { JobTags } from '../../domain/jobs/job-tags.js';
import type { JobText } from '../../domain/jobs/job-text.js';
import type { StoredTags } from '../../domain/tagger/stored-tags.js';
import type { BoardRegion, Ats } from '../../domain/taxonomy.js';
import type { PostingVerdict } from '../../domain/verdict.js';
import type { AiTagQueue } from './ai-tag-queue.js';
import type { UserWork } from './user-work.js';

/** A board as the fetch needs it, with its company: the company's name is part of each job's key. */
export interface BoardToFetch {
  id: string;
  ats: Ats;
  slug: string;
  region: BoardRegion;
  companyId: string;
  companyName: string;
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
  verdict: PostingVerdict;
  jobId: string | null;
  firstSeen: Date;
  /** It has a stored print: it was attached under the pair rule (migration 0006). */
  printed: boolean;
  /** What made its stored tags; null when it has none. */
  taggerVersion: string | null;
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
  /** The date the board gives; null when it gives none. */
  postedAt: Date | null;
}

export interface PostingRepository {
  /** Every open posting of one board, in one query. */
  openOnBoard(boardId: string): Promise<StoredPosting[]>;
  /**
   * Inserts new postings and rewrites changed ones, in batches. A posting saved here is open. A
   * developer posting keeps the job it points to, even a closed one when the posting was closed and
   * is listed again (the attach step then reopens that job or moves the posting); a posting that is
   * now not_developer leaves its job. Returns each saved posting's id and job by its external id.
   */
  save(boardId: string, postings: PostingToSave[], at: Date): Promise<Map<string, SavedPosting>>;
  /**
   * Holds these posting rows until the transaction ends, in id order, and returns the job each one
   * points to now and its stored key (read after the lock, so a job another transaction just gave
   * it is seen).
   */
  lockForAttach(postingIds: string[]): Promise<Map<string, LockedPosting>>;
  /** Points each posting at its job; a row that already points there is not written (data rule 3). */
  setJobs(moves: { postingId: string; jobId: string }[]): Promise<void>;
  /** Stores each posting's print; a row whose print is the same is not written (data rule 3). */
  savePrints(rows: { postingId: string; print: OpeningPrint }[]): Promise<void>;
  /**
   * The open developer postings on open jobs that the attach step weighs: those of these jobs, and
   * those with one of these titles (a dedup key without its place: `openingTitleOfKey`, in any
   * place) or requisitions. Each with its stored print (null when it has none yet) and its job's key.
   */
  openingsNear(near: {
    jobIds: string[];
    titles: string[];
    requisitions: string[];
  }): Promise<NearPosting[]>;
  /**
   * Per board that is not dead: its open developer postings with no job, or on a job but with no
   * print (attached before the pair rule), which a fetch of the board attaches. A posting whose
   * stored role is not stated is left out, since it can never get a job.
   */
  awaitingAttach(): Promise<BoardAwaitingAttach[]>;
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

export interface SavedPosting {
  id: string;
  jobId: string | null;
}

export interface LockedPosting {
  jobId: string | null;
  /** The key stored with its print; null when it has none yet. */
  key: string | null;
}

/** An open developer posting on an open job, as the attach step weighs it. */
export interface NearPosting {
  postingId: string;
  jobId: string;
  /** The key of the posting that opened the job. */
  jobKey: string;
  /** Null for a posting attached before prints were kept. */
  print: OpeningPrint | null;
}

export interface BoardAwaitingAttach {
  boardId: string;
  /** Open developer postings with no job. */
  postings: number;
  /** Open developer postings on a job but with no print: the pair rule has not judged them. */
  unjudged: number;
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
  boardId: string;
  /** The posting's company, through its board: the attach step keys the job by its name. */
  companyId: string;
  companyName: string;
  stored: StoredTags | null;
}

export interface PostingTagRepository {
  /** One posting and its stored tags; with `lock`, the posting row is held until the transaction ends. */
  forTagging(postingId: string, options?: { lock?: boolean }): Promise<PostingForTagging | null>;
  /** Inserts or replaces each posting's tags. */
  save(rows: { postingId: string; tags: StoredTags }[], at: Date): Promise<void>;
  /** For each of these postings that has stored tags: how the model read it. */
  aiPasses(postingIds: string[]): Promise<Map<string, AiPass>>;
  /** For each of these postings that has stored tags: the tags. */
  storedFor(postingIds: string[]): Promise<Map<string, StoredTags>>;
}

/** A job as the attach step reads it before deciding. Its key never changes once written. */
export interface JobKey {
  key: string;
  status: 'open' | 'closed';
}

/** A new job: its company, key, tags, text and date, all from the posting that opened it. */
export interface NewJob {
  companyId: string;
  key: string;
  tags: JobTags;
  text: JobText;
  postedAt: Date | null;
}

/** An open posting of a job, with its stored tags: what the lead rule picks from. */
export interface JobPosting {
  postingId: string;
  taggedAt: Date;
  stored: StoredTags;
}

/** What a job is brought up to date with. Text is null when the lead posting's text is not in hand. */
export interface JobUpdate {
  tags: JobTags;
  text: JobText | null;
  /** The earliest posted date of the postings in hand, kept when it is earlier than the job's. */
  postedAt: Date | null;
}

export interface JobRepository {
  /**
   * Takes a transaction lock per company key (the company part of a dedup key), in one sorted
   * pass, so every transaction that creates, reopens, joins, updates or closes a job of a company
   * takes its turn, and two transactions that meet the same companies in different orders cannot
   * wait on each other. Per company, not per key: one requisition joins postings of two keys.
   */
  lockCompanies(companyKeys: string[]): Promise<void>;
  /** The key and status of each of these jobs. */
  find(jobIds: string[]): Promise<Map<string, JobKey>>;
  /** Inserts these jobs and returns their ids, in the same order. */
  create(jobs: NewJob[], at: Date): Promise<string[]>;
  /** Opens a closed job again (its text comes back with the next update). */
  reopen(jobId: string, at: Date): Promise<void>;
  /** The open developer postings of each of these jobs that have a role tag, with their tags. */
  postingsOf(jobIds: string[]): Promise<Map<string, JobPosting[]>>;
  /** Brings an open job up to date; writes nothing when nothing differs (data rule 3). */
  update(jobId: string, next: JobUpdate, at: Date): Promise<boolean>;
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
  userWork: UserWork;
  /** In a transaction, a queued job commits with the transaction's writes (ADR 003). */
  aiTagQueue: AiTagQueue;
}

/** The catalog's repositories, plus a transaction over all of them. */
export interface CatalogStore extends CatalogRepositories {
  transaction<T>(work: (repositories: CatalogRepositories) => Promise<T>): Promise<T>;
}
