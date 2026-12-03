import type { ColumnType, Generated } from 'kysely';
import type {
  Arrangement,
  Ats,
  BoardRegion,
  Level,
  NOT_DEVELOPER,
  Role,
} from '../modules/catalog/domain/taxonomy.js';
import type { TagPath } from '../modules/catalog/domain/tagger/routing.js';
import type { AiFallback } from '../modules/catalog/domain/tagger/stored-tags.js';
import type { PostingVerdict } from '../modules/catalog/domain/verdict.js';

/**
 * The tables Kysely may query, written by hand next to the SQL migrations.
 * Every migration that adds or changes a table updates this file in the same commit.
 */
export interface DB {
  app_meta: {
    key: string;
    value: string;
    updated_at: Generated<Date>;
  };
  companies: CompaniesTable;
  boards: BoardsTable;
  postings: PostingsTable;
  jobs: JobsTable;
  skills: SkillsTable;
  title_word_weights: TitleWordWeightsTable;
  posting_tags: PostingTagsTable;
  catalog_ai_spend: CatalogAiSpendTable;
}

/** `bigint` ids: pg returns them as strings; a number or string may be sent. */
type Id = ColumnType<string, string | number, string | number>;
type GeneratedId = ColumnType<string, never, never>;
/** A timestamptz the database fills (`default now()`), which may still be set. */
type CreatedAt = ColumnType<Date, Date | string | undefined, Date | string>;
type Timestamp = ColumnType<Date, Date | string, Date | string>;
/** A text[] with `default '{}'`. */
type TextArray = ColumnType<string[], string[] | undefined, string[]>;

export type BoardState = 'candidate' | 'active' | 'dead';
export type { PostingVerdict };
export type JobStatus = 'open' | 'closed';

/** The posting's words behind each tag, keyed by tag name ("level", "arrangement", ...). */
export type JobEvidence = Record<string, unknown>;

export interface CompaniesTable {
  id: GeneratedId;
  name: string;
  domain: string | null;
  created_at: CreatedAt;
}

export interface BoardsTable {
  id: GeneratedId;
  company_id: Id;
  ats: Ats;
  slug: string;
  /** Where the board is hosted; 'global' unless set. */
  region: ColumnType<BoardRegion, BoardRegion | undefined, BoardRegion>;
  state: ColumnType<BoardState, BoardState | undefined, BoardState>;
  last_fetched_at: Timestamp | null;
  created_at: CreatedAt;
}

export interface PostingsTable {
  id: GeneratedId;
  board_id: Id;
  external_id: string;
  url: string;
  content_hash: string;
  verdict: PostingVerdict;
  verdict_reason: string;
  /** Null for a non-developer posting (the database refuses a job on one). */
  job_id: Id | null;
  first_seen: CreatedAt;
  closed_at: Timestamp | null;
  /**
   * What the pair rule compares (migration 0006): all three set together by the attach step, or all
   * null on a posting not attached since. Requisitions are "company|id".
   */
  dedup_key: string | null;
  text_sketch: ColumnType<number[] | null, number[] | null | undefined, number[] | null>;
  requisitions: ColumnType<string[] | null, string[] | null | undefined, string[] | null>;
  /** The date the board gives for the posting; null when it gives none (migration 0008). */
  posted_at: ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;
}

export interface JobsTable {
  id: GeneratedId;
  company_id: Id;
  title: string;
  role: Role;
  /** Null means "not stated" for this and the other nullable tags. */
  level: Level | null;
  years_min: number | null;
  arrangement: Arrangement | null;
  countries: TextArray;
  /** 320 characters of '0'/'1'; position = skills.bit. Any other length is refused. */
  skill_bits: ColumnType<string, string | undefined, string>;
  skills: TextArray;
  /** Computed by the database from the title (migration 0008); never written. */
  title_words: ColumnType<string[], never, never>;
  /** At most 280 characters; null once the job is closed. */
  excerpt: string | null;
  /** Null once the job is closed. */
  description: string | null;
  posted_at: Timestamp | null;
  status: ColumnType<JobStatus, JobStatus | undefined, JobStatus>;
  /** Send `JSON.stringify(evidence)`: pg would send a plain object fine, but not an array. */
  evidence: ColumnType<JobEvidence, string | undefined, string>;
  tagger_version: string;
  /** The key of the posting that opened the job. Two open jobs may share one (migration 0006). */
  dedup_key: string;
  created_at: CreatedAt;
  updated_at: CreatedAt;
}

export interface SkillsTable {
  id: GeneratedId;
  name: string;
  aliases: TextArray;
  /** Fixed forever: the database refuses a change, and refuses deleting the skill (retire it). */
  bit: ColumnType<number, number, never>;
  retired_at: Timestamp | null;
  created_at: CreatedAt;
}

export interface TitleWordWeightsTable {
  word: string;
  weight: number;
  updated_at: CreatedAt;
}

/** One posting's tags as last read (migration 0005). Null and '{}' mean "not stated". */
export interface PostingTagsTable {
  posting_id: Id;
  content_hash: string;
  role: Role | typeof NOT_DEVELOPER | null;
  level: Level | null;
  years_min: number | null;
  arrangement: Arrangement | null;
  countries: TextArray;
  skills: TextArray;
  /** Send `JSON.stringify(...)`; one key per tag, skills as {name: words}. */
  evidence: ColumnType<JobEvidence, string | undefined, string>;
  tagger_version: string;
  ai_path: TagPath | null;
  ai_sources: ColumnType<Record<string, string> | null, string | null | undefined, string | null>;
  ai_fallback: AiFallback | null;
  ai_fallback_detail: string | null;
  tagged_at: Timestamp;
}

/** `numeric`: pg returns it as a string, so no precision is lost on the way. */
type Numeric = ColumnType<string, string | number, string | number>;

/** One posting read by the catalog model, by UTC day: its reservation, then what it cost. */
export interface CatalogAiSpendTable {
  id: GeneratedId;
  /** 'YYYY-MM-DD', the UTC day. pg returns a date as a Date unless parsed; send the string. */
  day: ColumnType<string, string, string>;
  posting_id: Id | null;
  reserved_usd: Numeric;
  cost_usd: ColumnType<string | null, string | number | null | undefined, string | number | null>;
  calls: ColumnType<number, number | undefined, number>;
  input_tokens: ColumnType<number, number | undefined, number>;
  cached_input_tokens: ColumnType<number, number | undefined, number>;
  output_tokens: ColumnType<number, number | undefined, number>;
  reserved_at: Timestamp;
  settled_at: Timestamp | null;
}
