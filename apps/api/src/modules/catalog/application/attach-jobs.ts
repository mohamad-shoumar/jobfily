import { dedupKey } from '../domain/dedup/dedup-key.js';
import { type JobTags, jobTags } from '../domain/jobs/job-tags.js';
import { jobText } from '../domain/jobs/job-text.js';
import { leadPosting } from '../domain/jobs/lead-posting.js';
import type { StoredTags } from '../domain/tagger/stored-tags.js';
import type { TaggerInput } from '../domain/tagger/types.js';
import type { CatalogRepositories, NewJob } from './ports/catalog-store.js';

/**
 * An open developer posting whose text the caller has in hand: a fetch just read it, or an AI-tag
 * job carries it. The caller has already written its tags and verdict in this transaction.
 */
export interface PostingInHand {
  postingId: string;
  companyId: string;
  companyName: string;
  input: TaggerInput;
  postedAt: Date | null;
  /** The posting's stored tags, as just written. */
  tags: StoredTags;
}

export interface AttachWork {
  /** Postings to give a job, or to keep on theirs; their text is in hand. */
  inHand: PostingInHand[];
  /** Jobs that lost a posting (closed, or no longer a developer posting) or whose postings changed. */
  touched: string[];
}

export interface AttachResult {
  /** Postings given a job they did not point to before. */
  attached: number;
  created: number;
  reopened: number;
  /** Open jobs rewritten because their lead posting's tags, text or date changed. */
  updated: number;
  closed: number;
}

export const NOTHING_ATTACHED: AttachResult = {
  attached: 0,
  created: 0,
  reopened: 0,
  updated: 0,
  closed: 0,
};

interface Item extends PostingInHand {
  key: string;
  jobTags: JobTags;
}

const earliest = (dates: (Date | null)[]): Date | null =>
  dates.reduce<Date | null>(
    (min, d) => (d === null || (min !== null && min.getTime() <= d.getTime()) ? min : d),
    null,
  );

/**
 * The attach step (data rule 2: one job per opening). It runs inside the caller's transaction, from
 * the daily fetch and from the AI-tag worker, so both follow the same rules:
 *
 * - A posting's job is the open job with its key (company + cleaned title + place), else a new one.
 *   A posting listed again after it closed brings back its own job when that job has the same key and
 *   no open job holds the key. A changed posting stays on its job while its key is the same; a new
 *   key moves it to the job for that key, and the old job closes if nothing else keeps it open.
 * - Every job touched is brought up to date from its lead posting (domain/jobs/lead-posting.ts):
 *   all tags, their words and the tagger version from that one posting, and the title, description
 *   and excerpt from it when its text is in hand (no extra fetch); otherwise the job keeps its text.
 *   A job with no open posting left is closed, which deletes its text (the retention rule). Nothing
 *   is written when nothing differs (data rule 3).
 *
 * Concurrency: the posting rows are locked first, then one lock per key in a single sorted pass, then
 * the jobs are read and written. Two fetches of boards listing the same opening therefore take turns
 * on its key, and two that meet several keys in opposite orders cannot wait on each other. The unique
 * index on open jobs' keys stays the backstop.
 */
export async function attachToJobs(
  repos: CatalogRepositories,
  work: AttachWork,
  at: Date,
): Promise<AttachResult> {
  const items: Item[] = [];
  for (const posting of work.inHand) {
    const tags = jobTags(posting.tags);
    // No role to give a job (not stated): the posting stays without one; the catch-up leaves it out.
    if (tags === null) continue;
    const key = dedupKey({
      company: posting.companyName,
      title: posting.input.title,
      locationText: posting.input.locationText,
    });
    items.push({ ...posting, key, jobTags: tags });
  }
  items.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  if (items.length === 0 && work.touched.length === 0) return NOTHING_ATTACHED;

  const current = await repos.postings.lockForAttach(items.map((i) => i.postingId));
  const jobIdOf = (item: Item): string | null => current.get(item.postingId) ?? null;
  const known = [...new Set([...items.flatMap((i) => jobIdOf(i) ?? []), ...work.touched])];
  // A job's key never changes, so the keys read here are the ones to lock.
  const keysBefore = await repos.jobs.find(known);
  await repos.jobs.lockKeys([
    ...items.map((i) => i.key),
    ...[...keysBefore.values()].map((j) => j.key),
  ]);
  // Read again under the locks: another transaction may have closed or opened them meanwhile.
  const jobs = await repos.jobs.find(known);
  const open = await repos.jobs.openByKeys(items.map((i) => i.key));

  const result: AttachResult = { ...NOTHING_ATTACHED };
  const refresh = new Set(work.touched);
  const target = new Map<string, string>(); // posting id -> job id
  const toCreate = new Map<string, Item>(); // key -> the posting that opens the job
  for (const item of items) {
    const jobId = jobIdOf(item);
    const own = jobId === null ? undefined : jobs.get(jobId);
    if (jobId !== null && own?.key === item.key) {
      if (own.status === 'open') {
        target.set(item.postingId, jobId);
        continue;
      }
      if (!open.has(item.key)) {
        await repos.jobs.reopen(jobId, at);
        open.set(item.key, jobId);
        result.reopened++;
      }
    }
    if (jobId !== null) refresh.add(jobId);
    const openJob = open.get(item.key);
    if (openJob !== undefined) target.set(item.postingId, openJob);
    else if (!toCreate.has(item.key)) toCreate.set(item.key, item);
  }

  if (toCreate.size > 0) {
    const created = await create(repos, [...toCreate.values()], at);
    result.created = created.inserted;
    for (const [key, id] of created.ids) open.set(key, id);
    for (const item of items) {
      if (!target.has(item.postingId)) target.set(item.postingId, open.get(item.key)!);
    }
  }

  const moves: { postingId: string; jobId: string }[] = [];
  const inHandOf = new Map<string, Item[]>(); // job id -> its postings in hand
  for (const item of items) {
    const jobId = target.get(item.postingId)!;
    if (jobId !== jobIdOf(item)) moves.push({ postingId: item.postingId, jobId });
    refresh.add(jobId);
    inHandOf.set(jobId, [...(inHandOf.get(jobId) ?? []), item]);
  }
  await repos.postings.setJobs(moves);
  result.attached = moves.length;

  const ids = [...refresh].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  const postings = await repos.jobs.postingsOf(ids);
  const empty: string[] = [];
  for (const id of ids) {
    const lead = leadPosting(
      (postings.get(id) ?? []).map((p) => ({
        ...p,
        aiPath: p.stored.aiPath,
        aiFallback: p.stored.aiFallback,
      })),
    );
    const tags = lead === null ? null : jobTags(lead.stored);
    if (lead === null || tags === null) {
      empty.push(id);
      continue;
    }
    const hand = inHandOf.get(id) ?? [];
    const leadInHand = hand.find((i) => i.postingId === lead.postingId);
    const changed = await repos.jobs.update(
      id,
      {
        tags,
        text: leadInHand ? jobText(leadInHand.input) : null,
        postedAt: earliest(hand.map((i) => i.postedAt)),
      },
      at,
    );
    if (changed) result.updated++;
  }
  // The one path that closes a job: none of its postings is open any more.
  result.closed = await repos.jobs.closeWhereNoOpenPosting(empty, at);
  return result;
}

/** Inserts the new jobs; a key another transaction opened first is read back instead (the backstop). */
async function create(
  repos: CatalogRepositories,
  items: Item[],
  at: Date,
): Promise<{ ids: Map<string, string>; inserted: number }> {
  const jobs: NewJob[] = items.map((item) => ({
    companyId: item.companyId,
    key: item.key,
    tags: item.jobTags,
    text: jobText(item.input),
    postedAt: item.postedAt,
  }));
  const ids = await repos.jobs.create(jobs, at);
  const inserted = ids.size;
  const missing = items.map((i) => i.key).filter((key) => !ids.has(key));
  if (missing.length > 0) {
    for (const [key, id] of await repos.jobs.openByKeys(missing)) ids.set(key, id);
    const lost = missing.filter((key) => !ids.has(key));
    if (lost.length > 0) {
      throw new Error(`attach: no open job for ${lost.length} key(s) after inserting them`);
    }
  }
  return { ids, inserted };
}
