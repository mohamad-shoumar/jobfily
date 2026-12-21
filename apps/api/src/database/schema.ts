import type { FormQuestion } from '@jobfily/shared';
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
import type { RunFailure, RunState } from '../modules/autofill/domain/vocabulary.js';
import type { PostingVerdict } from '../modules/catalog/domain/verdict.js';
import type { RateLimitScope, SignInProvider } from '../modules/identity/domain/providers.js';
import type { McpScope } from '../modules/mcp/domain/scopes.js';
import type { ProfileField } from '../modules/profile/domain/fields.js';
import type {
  ClientKind,
  LimitScope as McpLimitScope,
  RevokeReason,
  TokenKind,
} from '../modules/mcp/domain/vocabulary.js';
import type { AppliedHow, ClosedReason, Stage } from '../modules/tracker/domain/vocabulary.js';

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
  users: UsersTable;
  user_identities: UserIdentitiesTable;
  sessions: SessionsTable;
  email_sign_in_tokens: EmailSignInTokensTable;
  google_sign_in_attempts: GoogleSignInAttemptsTable;
  sign_in_rate_limits: SignInRateLimitsTable;
  saved_filters: SavedFiltersTable;
  hidden_jobs: HiddenJobsTable;
  mcp_clients: McpClientsTable;
  mcp_authorization_requests: McpAuthorizationRequestsTable;
  mcp_grants: McpGrantsTable;
  mcp_authorization_codes: McpAuthorizationCodesTable;
  mcp_tokens: McpTokensTable;
  mcp_rate_limits: McpRateLimitsTable;
  profiles: ProfilesTable;
  resumes: ResumesTable;
  applications: ApplicationsTable;
  work_histories: WorkHistoriesTable;
  saved_answers: SavedAnswersTable;
  application_answers: ApplicationAnswersTable;
  autofill_runs: AutofillRunsTable;
  question_categories: QuestionCategoriesTable;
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
   * What the pair rule compares (migrations 0006, 0011): all five set together by the attach step,
   * or all null on a posting not attached since. Requisitions are "company|id"; places and
   * named_places are bare place names (domain/dedup/place-ties.ts).
   */
  dedup_key: string | null;
  text_sketch: ColumnType<number[] | null, number[] | null | undefined, number[] | null>;
  requisitions: ColumnType<string[] | null, string[] | null | undefined, string[] | null>;
  places: ColumnType<string[] | null, string[] | null | undefined, string[] | null>;
  named_places: ColumnType<string[] | null, string[] | null | undefined, string[] | null>;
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

/** A uuid the database makes (`gen_random_uuid()`); random, so it tells nothing about counts. */
type GeneratedUuid = ColumnType<string, never, never>;

/** One person (migration 0007). The email is trimmed and lower case; the database refuses any other. */
export interface UsersTable {
  id: GeneratedUuid;
  email: string;
  created_at: CreatedAt;
}

/** How a user signs in: Google's `sub`, or the email for email links. */
export interface UserIdentitiesTable {
  id: GeneratedId;
  user_id: string;
  provider: SignInProvider;
  subject: string;
  created_at: CreatedAt;
}

/** One signed-in browser. Only the SHA-256 of the cookie's token is stored. */
export interface SessionsTable {
  id: GeneratedUuid;
  user_id: string;
  token_hash: Buffer;
  created_at: Timestamp;
  last_seen_at: Timestamp;
  expires_at: Timestamp;
  absolute_expires_at: Timestamp;
  revoked_at: Timestamp | null;
}

/** One email link: a selector to look up and the SHA-256 of its secret verifier. Single use, 15 min. */
export interface EmailSignInTokensTable {
  id: GeneratedId;
  selector: string;
  verifier_hash: Buffer;
  email: string;
  created_at: Timestamp;
  expires_at: Timestamp;
  used_at: Timestamp | null;
}

/** One unfinished "Continue with Google": the state's hash, the nonce and the PKCE verifier. */
export interface GoogleSignInAttemptsTable {
  state_hash: Buffer;
  nonce: string;
  code_verifier: string;
  created_at: Timestamp;
  expires_at: Timestamp;
}

/** Email-link requests in one fixed window, per SHA-256 of an email or an IP. */
export interface SignInRateLimitsTable {
  scope: RateLimitScope;
  key_hash: Buffer;
  window_start: Timestamp;
  hits: number;
}

/** One user's saved shortlist filters (migration 0009). Skills are the registry's names. */
export interface SavedFiltersTable {
  user_id: string;
  roles: Role[];
  levels: ColumnType<Level[], Level[] | undefined, Level[]>;
  countries: TextArray;
  remote: ColumnType<boolean, boolean | undefined, boolean>;
  arrangements: ColumnType<Arrangement[], Arrangement[] | undefined, Arrangement[]>;
  skills: TextArray;
  /** Null: the api's default window (data rule 8). */
  posted_within_days: number | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/**
 * A job one user marked "not for me" (migration 0009): never on their shortlist again. No reason
 * or note since migration 0013.
 */
export interface HiddenJobsTable {
  user_id: string;
  job_id: Id;
  created_at: Timestamp;
}

/** A client of the MCP server (migration 0010): registered here, or a metadata document's copy. */
export interface McpClientsTable {
  id: string;
  kind: ClientKind;
  name: string | null;
  uri: string | null;
  redirect_uris: string[];
  created_at: Timestamp;
  /** A metadata document's copy is read again after this; null for a registered client. */
  refresh_after: Timestamp | null;
}

/** An authorization request waiting on the consent page, by the SHA-256 of its id. 10 minutes. */
export interface McpAuthorizationRequestsTable {
  id_hash: Buffer;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  scopes: McpScope[];
  resource: string;
  state: string | null;
  created_at: Timestamp;
  expires_at: Timestamp;
}

/** One user's connection to one client, and the family of tokens issued under it. */
export interface McpGrantsTable {
  id: GeneratedUuid;
  user_id: string;
  client_id: string;
  scopes: McpScope[];
  resource: string;
  created_at: Timestamp;
  revoked_at: Timestamp | null;
  revoked_reason: RevokeReason | null;
}

/** An authorization code, by its SHA-256: single use, bound to the user who approved. */
export interface McpAuthorizationCodesTable {
  code_hash: Buffer;
  user_id: string;
  client_id: string;
  redirect_uri: string;
  code_challenge: string;
  scopes: McpScope[];
  resource: string;
  created_at: Timestamp;
  expires_at: Timestamp;
  used_at: Timestamp | null;
  grant_id: string | null;
}

/** An access or refresh token, by its SHA-256. A refresh token is used once. */
export interface McpTokensTable {
  token_hash: Buffer;
  grant_id: string;
  kind: TokenKind;
  created_at: Timestamp;
  expires_at: Timestamp;
  used_at: Timestamp | null;
}

/** MCP requests per connection, and client registrations per IP, in fixed windows. */
export interface McpRateLimitsTable {
  /** connection, registration, and authorize (per client IP, migration 0012). */
  scope: McpLimitScope;
  key_hash: Buffer;
  window_start: Timestamp;
  hits: number;
}

/**
 * One user's profile (migrations 0014, 0015, 0016): the broad field they work in, the answers
 * application forms ask, grouped as packages/shared ProfileAnswers, and when they asked to be
 * emailed once their field gets jobs. A group never saved is absent from `answers`.
 */
export interface ProfilesTable {
  user_id: string;
  field: ProfileField | null;
  /** Read back parsed; written as JSON text. */
  answers: ColumnType<Record<string, unknown>, string | undefined, string>;
  onboarded_at: Timestamp | null;
  /** Null unless they asked; only for a field with no jobs yet (a CHECK). */
  field_notify_at: Timestamp | null;
  created_at: Timestamp;
  updated_at: Timestamp;
}

/** One user's CV, the PDF as uploaded (migration 0014). A new upload replaces it. */
export interface ResumesTable {
  user_id: string;
  file_name: string;
  size_bytes: number;
  sha256: Buffer;
  content: Buffer;
  uploaded_at: Timestamp;
}

/** One card of a user's tracker (migration 0017). */
export interface ApplicationsTable {
  user_id: string;
  job_id: Id;
  stage: Stage;
  /** Set only while the stage is `closed`. */
  closed_reason: ClosedReason | null;
  saved_at: Timestamp;
  /** When it was first applied to; kept when the card moves on, cleared when it goes back to saved. */
  applied_at: Timestamp | null;
  applied_how: AppliedHow | null;
  stage_changed_at: Timestamp;
}

/** A json array with `default '[]'`: read back parsed, written as JSON text. */
type JsonList = ColumnType<unknown[], string | undefined, string>;

/** One user's jobs and schools, as application forms ask them (migration 0018). */
export interface WorkHistoriesTable {
  user_id: string;
  work: JsonList;
  education: JsonList;
  updated_at: Timestamp;
}

/** An answer for any job's form, by questionKey() of packages/shared (migration 0019). */
export interface SavedAnswersTable extends AnswersTable {
  /** The job of the form it was saved from, and that job's company; both null when none (0021). */
  source_job_id: ColumnType<string | null, string | null | undefined, string | null>;
  source_company: ColumnType<string | null, string | null | undefined, string | null>;
}

interface AnswersTable {
  user_id: string;
  question_key: string;
  question: string;
  answer: string;
  updated_at: Timestamp;
}

/** An answer for one job's form only; it goes with the job's card (migration 0019). */
export interface ApplicationAnswersTable extends AnswersTable {
  job_id: Id;
}

/** How the last fill of a job's form went (migration 0019). */
export interface AutofillRunsTable {
  user_id: string;
  job_id: Id;
  state: RunState;
  failure: RunFailure | null;
  filled: number;
  total: number;
  needs_you: JsonList;
  questions: JsonList;
  started_at: Timestamp;
  updated_at: Timestamp;
}

/**
 * A question of real application forms and its category, shared by all users (migration 0022).
 * category, confident, set_by and categorized_at are set together, or none of them.
 */
export interface QuestionCategoriesTable {
  question_key: string;
  question: string;
  kind: FormQuestion['kind'];
  options: JsonList;
  first_seen_at: Timestamp;
  category: string | null;
  subject: string | null;
  confident: boolean | null;
  set_by: string | null;
  categorized_at: Timestamp | null;
}
