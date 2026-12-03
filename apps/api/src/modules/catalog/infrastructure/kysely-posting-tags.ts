import { sql } from 'kysely';
import type { Database } from '../../../database/database.js';
import type { JobEvidence } from '../../../database/schema.js';
import type {
  AiPass,
  PostingForTagging,
  PostingTagRepository,
} from '../application/ports/catalog-store.js';
import { tagEvidence } from '../domain/jobs/job-tags.js';
import type { StoredTags } from '../domain/tagger/stored-tags.js';
import type { PostingTags } from '../domain/tagger/types.js';
import { NOT_STATED, type Tagged } from '../domain/taxonomy.js';

/** Rows per insert: 15 values each keeps one statement far under Postgres's 65,535 parameters. */
const BATCH = 1000;

const valueOf = <T>(tag: Tagged<T>): T | null => (tag.value === NOT_STATED ? null : tag.value);
const tagged = <T>(value: T | null, evidence: unknown): Tagged<T> =>
  value === null
    ? { value: NOT_STATED, evidence: null }
    : { value, evidence: typeof evidence === 'string' ? evidence : null };

function toRow(postingId: string, row: StoredTags, at: Date) {
  const { tags } = row;
  const countries = valueOf(tags.countries);
  const evidence: JobEvidence = { ...tagEvidence(tags) };
  return {
    posting_id: postingId,
    content_hash: row.contentHash,
    role: valueOf(tags.role),
    level: valueOf(tags.level),
    years_min: valueOf(tags.yearsMin),
    arrangement: valueOf(tags.arrangement),
    countries: countries ?? [],
    skills: tags.skills.map((s) => s.name),
    evidence: JSON.stringify(evidence),
    tagger_version: row.taggerVersion,
    ai_path: row.aiPath,
    ai_sources: row.aiSources === null ? null : JSON.stringify(row.aiSources),
    ai_fallback: row.aiFallback,
    ai_fallback_detail: row.aiFallbackDetail,
    tagged_at: at,
  };
}

export interface TagsRow {
  content_hash: string;
  role: Exclude<PostingTags['role']['value'], typeof NOT_STATED> | null;
  level: Exclude<PostingTags['level']['value'], typeof NOT_STATED> | null;
  years_min: number | null;
  arrangement: Exclude<PostingTags['arrangement']['value'], typeof NOT_STATED> | null;
  countries: string[];
  skills: string[];
  evidence: JobEvidence;
  tagger_version: string;
  ai_path: StoredTags['aiPath'];
  ai_sources: Record<string, string> | null;
  ai_fallback: StoredTags['aiFallback'];
  ai_fallback_detail: string | null;
}

/** Stored tags as read back from a posting_tags row (also used for a job's postings). */
export function fromRow(row: TagsRow): StoredTags {
  const ev = row.evidence;
  const skillWords = (ev.skills ?? {}) as Record<string, string>;
  return {
    contentHash: row.content_hash,
    tags: {
      role: tagged(row.role, ev.role),
      level: tagged(row.level, ev.level),
      yearsMin: tagged(row.years_min, ev.yearsMin),
      arrangement: tagged(row.arrangement, ev.arrangement),
      countries: tagged(row.countries.length === 0 ? null : row.countries, ev.countries),
      skills: row.skills.map((name) => ({ name, evidence: skillWords[name] ?? '' })),
    },
    taggerVersion: row.tagger_version,
    aiPath: row.ai_path,
    aiSources: row.ai_sources as StoredTags['aiSources'],
    aiFallback: row.ai_fallback,
    aiFallbackDetail: row.ai_fallback_detail,
  };
}

export class KyselyPostingTags implements PostingTagRepository {
  constructor(private readonly db: Database) {}

  async forTagging(
    postingId: string,
    options: { lock?: boolean } = {},
  ): Promise<PostingForTagging | null> {
    let query = this.db
      .selectFrom('postings')
      .innerJoin('boards', 'boards.id', 'postings.board_id')
      .innerJoin('companies', 'companies.id', 'boards.company_id')
      .leftJoin('posting_tags', 'posting_tags.posting_id', 'postings.id')
      .select([
        'companies.id as company_id',
        'postings.board_id',
        'companies.name as company_name',
        'postings.id',
        'postings.content_hash as posting_hash',
        'postings.closed_at',
        'postings.verdict',
        'postings.job_id',
        'posting_tags.content_hash',
        'posting_tags.role',
        'posting_tags.level',
        'posting_tags.years_min',
        'posting_tags.arrangement',
        'posting_tags.countries',
        'posting_tags.skills',
        'posting_tags.evidence',
        'posting_tags.tagger_version',
        'posting_tags.ai_path',
        'posting_tags.ai_sources',
        'posting_tags.ai_fallback',
        'posting_tags.ai_fallback_detail',
      ])
      .where('postings.id', '=', postingId);
    if (options.lock) query = query.forUpdate('postings');
    const row = await query.executeTakeFirst();
    if (!row) return null;
    return {
      id: row.id,
      contentHash: row.posting_hash,
      open: row.closed_at === null,
      verdict: row.verdict,
      jobId: row.job_id,
      boardId: row.board_id,
      companyId: row.company_id,
      companyName: row.company_name,
      stored: row.content_hash === null ? null : fromRow(row as TagsRow),
    };
  }

  async save(rows: { postingId: string; tags: StoredTags }[], at: Date): Promise<void> {
    for (let i = 0; i < rows.length; i += BATCH) {
      const values = rows.slice(i, i + BATCH).map((r) => toRow(r.postingId, r.tags, at));
      await this.db
        .insertInto('posting_tags')
        .values(values)
        .onConflict((oc) =>
          oc.column('posting_id').doUpdateSet((eb) => ({
            content_hash: eb.ref('excluded.content_hash'),
            role: eb.ref('excluded.role'),
            level: eb.ref('excluded.level'),
            years_min: eb.ref('excluded.years_min'),
            arrangement: eb.ref('excluded.arrangement'),
            countries: eb.ref('excluded.countries'),
            skills: eb.ref('excluded.skills'),
            evidence: eb.ref('excluded.evidence'),
            tagger_version: eb.ref('excluded.tagger_version'),
            ai_path: eb.ref('excluded.ai_path'),
            ai_sources: eb.ref('excluded.ai_sources'),
            ai_fallback: eb.ref('excluded.ai_fallback'),
            ai_fallback_detail: eb.ref('excluded.ai_fallback_detail'),
            tagged_at: eb.ref('excluded.tagged_at'),
          })),
        )
        .execute();
    }
  }

  async storedFor(postingIds: string[]): Promise<Map<string, StoredTags>> {
    if (postingIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('posting_tags')
      .selectAll()
      .where(sql<boolean>`posting_id = any(${postingIds}::bigint[])`)
      .execute();
    return new Map(rows.map((r) => [r.posting_id, fromRow(r)]));
  }

  async aiPasses(postingIds: string[]): Promise<Map<string, AiPass>> {
    if (postingIds.length === 0) return new Map();
    const rows = await this.db
      .selectFrom('posting_tags')
      .select(['posting_id', 'content_hash', 'tagger_version', 'ai_fallback'])
      .where(sql<boolean>`posting_id = any(${postingIds}::bigint[])`)
      .execute();
    return new Map(
      rows.map((r) => [
        r.posting_id,
        { contentHash: r.content_hash, taggerVersion: r.tagger_version, aiFallback: r.ai_fallback },
      ]),
    );
  }
}
