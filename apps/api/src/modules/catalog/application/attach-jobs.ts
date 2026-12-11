import {
  companyOf,
  companyOfKey,
  type OpeningPrint,
  openingPrint,
  openingTitleOfKey,
} from '../domain/dedup/same-opening.js';
import { type JobTags, jobTags } from '../domain/jobs/job-tags.js';
import { jobText } from '../domain/jobs/job-text.js';
import { leadPosting } from '../domain/jobs/lead-posting.js';
import { type JobToPlaceIn, placePostings } from '../domain/jobs/place-postings.js';
import type { StoredTags } from '../domain/tagger/stored-tags.js';
import type { TaggerInput } from '../domain/tagger/types.js';
import type { CatalogRepositories, NewJob } from './ports/catalog-store.js';

/**
 * An open developer posting whose text the caller has in hand: a fetch just read it, or an AI-tag
 * job carries it. The caller has already written its tags and verdict in this transaction.
 */
export interface PostingInHand {
  postingId: string;
  /** The board it is listed on: the pair rule compares postings on one board more strictly. */
  boardId: string;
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
  print: OpeningPrint;
  jobTags: JobTags;
}

const earliest = (dates: (Date | null)[]): Date | null =>
  dates.reduce<Date | null>(
    (min, d) => (d === null || (min !== null && min.getTime() <= d.getTime()) ? min : d),
    null,
  );

/**
 * The attach step (data rule 2: one job per opening, decided by the pair rule; ADR 013). It runs
 * inside the caller's transaction, from the daily fetch and from the AI-tag worker, so both follow
 * the same rules:
 *
 * - Each posting in hand gets its print (domain/dedup/same-opening.ts: its key, a sketch of its
 *   text, its requisitions, its places and the places it names), stored on its row. Its job is then
 *   chosen by placePostings (domain/jobs/place-postings.ts) among its own job and the open jobs
 *   holding a posting of its company and title in any place, or one of its requisitions, judged
 *   against every open posting of each, by their stored prints: no full text is compared, and no
 *   job is read beyond those.
 * - A posting that leaves a job, or a job that lost a posting, may leave it with no open posting:
 *   it is closed. A closed posting listed again brings back its own job when nothing open holds its
 *   opening and its key is still its own.
 * - When a posting moves to another job and leaves its old one closed (an employer edited its title
 *   or place), what users did with the old job goes along: their cards, answers, fills and "not for
 *   me" (ports/user-work.ts).
 * - Every job touched is brought up to date from its lead posting (domain/jobs/lead-posting.ts):
 *   all tags, their words and the tagger version from that one posting, and the title, description
 *   and excerpt from it when its text is in hand (no extra fetch); otherwise the job keeps its text.
 *   A job with no open posting left is closed, which deletes its text (the retention rule). Nothing
 *   is written when nothing differs (data rule 3).
 *
 * Concurrency, in this lock order: the posting rows in hand first (by id), then one lock per
 * company key in a single sorted pass (KyselyJobs.lockCompanies), then the jobs and their postings
 * are read and written. The pair rule only ever joins postings of one company key (one dedup key,
 * one company's title in places its text ties, or one company's requisition), so two transactions
 * that could give one opening two jobs take turns on its company, and two that meet several
 * companies in opposite orders cannot wait on each other. Per company, not per key: one
 * requisition, or one title in two tied places, joins postings of two keys. Nothing else in the
 * database stops two open jobs for one opening, since one key may hold two openings.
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
    const print = openingPrint({
      company: posting.companyName,
      board: posting.boardId,
      title: posting.input.title,
      locationText: posting.input.locationText,
      descriptionText: posting.input.descriptionText,
    });
    items.push({ ...posting, print, jobTags: tags });
  }
  if (items.length === 0 && work.touched.length === 0) return NOTHING_ATTACHED;

  const locked = await repos.postings.lockForAttach(items.map((i) => i.postingId));
  const jobIdOf = (item: Item): string | null => locked.get(item.postingId)?.jobId ?? null;
  const known = [...new Set([...items.flatMap((i) => jobIdOf(i) ?? []), ...work.touched])];
  // A job's key never changes, so the companies read here are the ones to lock.
  const jobsBefore = await repos.jobs.find(known);
  await repos.jobs.lockCompanies([
    ...items.map((i) => companyOf(i.print)),
    ...[...jobsBefore.values()].map((j) => companyOfKey(j.key)),
  ]);
  // Read again under the locks: another transaction may have closed or opened them meanwhile.
  const jobs = await repos.jobs.find(known);
  await repos.postings.savePrints(items.map((i) => ({ postingId: i.postingId, print: i.print })));
  const near = await repos.postings.openingsNear({
    jobIds: known.filter((id) => jobs.get(id)?.status === 'open'),
    titles: [...new Set(items.map((i) => openingTitleOfKey(i.print.key)))],
    requisitions: [...new Set(items.flatMap((i) => i.print.requisitions))],
  });

  const candidates = new Map<string, JobToPlaceIn>();
  for (const [id, job] of jobs) {
    candidates.set(id, { key: job.key, open: job.status === 'open', postings: new Map() });
  }
  for (const n of near) {
    const job = candidates.get(n.jobId) ?? { key: n.jobKey, open: true, postings: new Map() };
    job.postings.set(n.postingId, n.print);
    candidates.set(n.jobId, job);
  }
  const placed = placePostings(
    items.map((i) => ({
      postingId: i.postingId,
      print: i.print,
      jobId: jobIdOf(i),
      storedKey: locked.get(i.postingId)?.key ?? null,
    })),
    candidates,
  );

  const result: AttachResult = { ...NOTHING_ATTACHED };
  for (const jobId of placed.reopened) {
    await repos.jobs.reopen(jobId, at);
    result.reopened++;
  }
  const byId = new Map(items.map((i) => [i.postingId, i]));
  const refs = [...placed.created];
  const ids = await repos.jobs.create(
    refs.map(([, postingId]) => newJob(byId.get(postingId)!)),
    at,
  );
  result.created = ids.length;
  const idOf = new Map(refs.map(([ref], n) => [ref, ids[n]!]));

  const refresh = new Set(work.touched);
  const moves: { postingId: string; jobId: string }[] = [];
  const inHandOf = new Map<string, Item[]>(); // job id -> its postings in hand
  const jobIdNow = (item: Item): string => {
    const ref = placed.jobOf.get(item.postingId)!;
    return idOf.get(ref) ?? ref;
  };
  for (const item of items) {
    const jobId = jobIdNow(item);
    const before = jobIdOf(item);
    if (jobId !== before) moves.push({ postingId: item.postingId, jobId });
    if (before !== null) refresh.add(before);
    refresh.add(jobId);
    inHandOf.set(jobId, [...(inHandOf.get(jobId) ?? []), item]);
  }
  await repos.postings.setJobs(moves);
  result.attached = moves.length;

  const refreshIds = [...refresh].sort((a, b) => (BigInt(a) < BigInt(b) ? -1 : 1));
  const postings = await repos.jobs.postingsOf(refreshIds);
  const empty: string[] = [];
  for (const id of refreshIds) {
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
  await carryUserWork(
    repos,
    items.map((item) => ({ postingId: item.postingId, from: jobIdOf(item), to: jobIdNow(item) })),
  );
  return result;
}

const byPosting = (a: { postingId: string }, b: { postingId: string }) =>
  BigInt(a.postingId) < BigInt(b.postingId) ? -1 : 1;

/** Each job a posting left, if it is closed now, hands what users did with it to that posting's job. */
async function carryUserWork(
  repos: CatalogRepositories,
  postings: { postingId: string; from: string | null; to: string }[],
): Promise<void> {
  const next = new Map<string, string>();
  // Postings that left one job for two: the oldest decides.
  for (const { from, to } of [...postings].sort(byPosting))
    if (from !== null && from !== to && !next.has(from)) next.set(from, to);
  if (next.size === 0) return;
  const jobs = await repos.jobs.find([...next.keys()]);
  for (const [from, to] of next)
    if (jobs.get(from)?.status === 'closed') await repos.userWork.carry(from, to);
}

/** A new job, from the posting that opens it: its company, key, tags, text and date. */
function newJob(item: Item): NewJob {
  return {
    companyId: item.companyId,
    key: item.print.key,
    tags: item.jobTags,
    text: jobText(item.input),
    postedAt: item.postedAt,
  };
}
