import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Database } from '../database/database.js';
import { TaggerLabelFile, type TaggerLabel } from '../evals/labels.js';
import { dedupKey } from '../modules/catalog/domain/dedup/dedup-key.js';
import { type JobTags, jobTags } from '../modules/catalog/domain/jobs/job-tags.js';
import { jobText } from '../modules/catalog/domain/jobs/job-text.js';
import { codeTags } from '../modules/catalog/domain/tagger/stored-tags.js';
import { KyselyJobs } from '../modules/catalog/infrastructure/kysely-jobs.js';
import { KyselyPostingTags } from '../modules/catalog/infrastructure/kysely-posting-tags.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../..');

let tune: TaggerLabel[] | undefined;

/** The real postings of the tagger's tune split (evals/tagger/tune.json), by id. */
export function tunePosting(id: string): TaggerLabel['input'] {
  tune ??= TaggerLabelFile.parse(
    JSON.parse(readFileSync(join(root, 'evals/tagger/tune.json'), 'utf8')),
  );
  const found = tune.find((l) => l.id === id);
  if (!found) throw new Error(`no posting ${id} in evals/tagger/tune.json`);
  return found.input;
}

/** Every title in the tune split: real titles, in many languages and shapes. */
export function tuneTitles(): string[] {
  tunePosting(tune?.[0]?.id ?? 'greenhouse:stripe:8243615');
  return tune!.map((l) => l.input.title);
}

export interface TuneJob {
  /** A posting of evals/tagger/tune.json, e.g. "greenhouse:stripe:8243615". */
  id: string;
  /** The date its board gave, or null when it gave none. */
  postedAt: Date | null;
  /** When the catalog first saw the posting. */
  firstSeen: Date;
  /** More postings of the same opening on its board (re-posts), each with its own dates. */
  reposts?: { postedAt: Date | null; firstSeen: Date; closed?: boolean }[];
  status?: 'open' | 'closed';
}

export interface StoredTuneJob {
  jobId: string;
  tags: JobTags;
  title: string;
  url: string;
}

/**
 * Stores real tune postings as the catalog does: each tagged by the code rules, its job's tags
 * copied by `jobTags` and the row written by the catalog's own repository; its posting points to it.
 * Re-posts are more postings on the same board pointing to the same job.
 */
export async function storeTuneJobs(db: Database, jobs: TuneJob[]): Promise<StoredTuneJob[]> {
  const stored: StoredTuneJob[] = [];
  for (const job of jobs) {
    const input = tunePosting(job.id);
    const postingTags = codeTags('tune', input);
    const tags = jobTags(postingTags);
    if (tags === null) throw new Error(`${job.id} is not a developer posting to the code rules`);
    const companyId =
      (
        await db
          .selectFrom('companies')
          .select('id')
          .where('name', '=', input.board)
          .executeTakeFirst()
      )?.id ??
      (
        await db
          .insertInto('companies')
          .values({ name: input.board })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    const boardId =
      (
        await db
          .selectFrom('boards')
          .select('id')
          .where('ats', '=', input.ats)
          .where('slug', '=', input.board)
          .executeTakeFirst()
      )?.id ??
      (
        await db
          .insertInto('boards')
          .values({ company_id: companyId, ats: input.ats, slug: input.board, state: 'active' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
    const [jobId] = await new KyselyJobs(db).create(
      [
        {
          companyId,
          key: dedupKey({
            company: input.board,
            title: input.title,
            locationText: input.locationText,
          }),
          tags,
          text: jobText(input),
          postedAt: job.postedAt,
        },
      ],
      job.firstSeen,
    );
    const listings = [{ postedAt: job.postedAt, firstSeen: job.firstSeen }, ...(job.reposts ?? [])];
    for (const [i, listing] of listings.entries()) {
      const closed = job.status === 'closed' || ('closed' in listing && listing.closed === true);
      const { id: postingId } = await db
        .insertInto('postings')
        .values({
          board_id: boardId,
          external_id: i === 0 ? input.externalId : `${input.externalId}-repost-${i}`,
          url: i === 0 ? input.url : `${input.url}#repost-${i}`,
          content_hash: `tune:${i}`,
          verdict: 'developer',
          verdict_reason: `${tags.role}: tune posting`,
          job_id: jobId!,
          first_seen: listing.firstSeen,
          posted_at: listing.postedAt,
          closed_at: closed ? listing.firstSeen : null,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      // Tagged when first seen: the lead posting (the link a job shows) is the one tagged last.
      await new KyselyPostingTags(db).save([{ postingId, tags: postingTags }], listing.firstSeen);
    }
    if (job.status === 'closed') {
      await db
        .updateTable('jobs')
        .set({ status: 'closed', description: null, excerpt: null })
        .where('id', '=', jobId!)
        .execute();
    }
    stored.push({ jobId: jobId!, tags, title: input.title, url: input.url });
  }
  return stored;
}
