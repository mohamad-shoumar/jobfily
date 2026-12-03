import { type OpeningPrint, openingSimilarity, sameOpening } from '../dedup/same-opening.js';

/** A posting the attach step has in hand, with its print just made. */
export interface PostingToPlace {
  postingId: string;
  print: OpeningPrint;
  /** The job it points to now, open or closed, or null. */
  jobId: string | null;
  /** The key stored with its print when it was last attached; null when it has none yet. */
  storedKey: string | null;
}

/** A job the placement may use: a posting's own job, or a candidate found by key or requisition. */
export interface JobToPlaceIn {
  /** The key of the posting that opened the job. */
  key: string;
  open: boolean;
  /** Its open postings with their stored prints; null for one attached before prints were kept. */
  postings: Map<string, OpeningPrint | null>;
}

export interface Placements {
  /** Each posting's job: an existing job's id, or a "new:<n>" ref for a job to create. */
  jobOf: Map<string, string>;
  /** Closed jobs opened again for their own postings, in id order. */
  reopened: string[];
  /** Jobs to create, by ref: the posting (lowest id) whose text and tags open each one. */
  created: Map<string, string>;
}

/** Enough to settle any chain of moves the postings of one attach make, with room to spare. */
const MAX_PASSES = 4;

const NEW = 'new:';
const isNew = (ref: string) => ref.startsWith(NEW);

/** Job order for ties: existing jobs oldest (lowest id) first, then new ones in the order made. */
function before(a: string, b: string): boolean {
  if (isNew(a) !== isNew(b)) return !isNew(a);
  if (isNew(a)) return Number(a.slice(NEW.length)) < Number(b.slice(NEW.length));
  return BigInt(a) < BigInt(b);
}

const byPostingId = (a: PostingToPlace, b: PostingToPlace) =>
  BigInt(a.postingId) < BigInt(b.postingId) ? -1 : 1;

/** What a job's other postings say about a posting (see placePostings). */
interface Reading {
  /** The most text shared with one of its postings of the same opening; -1 when none is. */
  best: number;
  /** One of its postings is on the same board, with the same key, and not a copy: another opening. */
  conflict: boolean;
  /** One of its postings has no print yet: it can't be told apart. */
  unknown: boolean;
  others: number;
}

/**
 * Which job each posting in hand belongs to (data rule 2, ADR 013). The pair rule (sameOpening)
 * compares two postings and is not transitive, so a job is judged by all its open postings:
 *
 * 1. A posting stays on its open job while another posting of it is the same opening, or has no
 *    print yet (not judged since prints were kept: unknown, never "different"), and no posting of it
 *    conflicts: one on the same board with the same key that is not a copy is another opening, so
 *    the job is that opening's.
 * 2. Else it joins the open job holding a posting of its opening with no conflict, sharing the most
 *    text; on a tie, the oldest job.
 * 3. Else, alone on its job, it stays while its own key stays (its title and place): edited text is
 *    still the same posting, a new title is another opening. With no stored key, it is compared with
 *    the job's key.
 * 4. Else its own closed job opens again when its key is that job's (a posting listed again);
 *    else a new job.
 *
 * Postings are taken in id order, and again until none moves (at most MAX_PASSES), so the result
 * does not depend on the order they came in, and placing them again on that result moves nothing.
 */
export function placePostings(
  postings: PostingToPlace[],
  jobs: Map<string, JobToPlaceIn>,
): Placements {
  const order = [...postings].sort(byPostingId);
  const members = new Map<string, Map<string, OpeningPrint | null>>();
  const keyOf = new Map<string, string>();
  for (const [id, job] of jobs) {
    keyOf.set(id, job.key);
    if (job.open) members.set(id, new Map(job.postings));
  }
  const at = new Map<string, string | null>();
  for (const p of order) {
    const own = p.jobId === null ? undefined : members.get(p.jobId);
    at.set(p.postingId, own === undefined ? null : p.jobId);
    own?.set(p.postingId, p.print);
  }
  const reopened = new Set<string>();
  let made = 0;

  const read = (p: PostingToPlace, jobId: string): Reading => {
    const reading: Reading = { best: -1, conflict: false, unknown: false, others: 0 };
    for (const [id, q] of members.get(jobId)!) {
      if (id === p.postingId) continue;
      reading.others++;
      if (q === null) reading.unknown = true;
      else if (sameOpening(p.print, q))
        reading.best = Math.max(reading.best, openingSimilarity(p.print, q));
      else if (q.board === p.print.board && q.key === p.print.key) reading.conflict = true;
    }
    return reading;
  };
  const stillItself = (p: PostingToPlace, jobId: string): boolean =>
    jobId === p.jobId && p.storedKey !== null
      ? p.storedKey === p.print.key
      : keyOf.get(jobId) === p.print.key;

  const choose = (p: PostingToPlace, from: string | null): string => {
    const own = from === null ? null : read(p, from);
    if (own !== null && !own.conflict && (own.best >= 0 || own.unknown)) return from!;
    let target: string | null = null;
    let score = -1;
    for (const jobId of members.keys()) {
      if (jobId === from) continue;
      const r = read(p, jobId);
      if (r.conflict || r.best < 0) continue;
      if (r.best > score || (r.best === score && before(jobId, target!))) {
        target = jobId;
        score = r.best;
      }
    }
    if (target !== null) return target;
    if (own !== null && own.others === 0 && stillItself(p, from!)) return from!;
    if (p.jobId !== null && jobs.has(p.jobId) && !members.has(p.jobId) && stillItself(p, p.jobId)) {
      members.set(p.jobId, new Map());
      reopened.add(p.jobId);
      return p.jobId;
    }
    const ref = `${NEW}${made++}`;
    members.set(ref, new Map());
    keyOf.set(ref, p.print.key);
    return ref;
  };

  for (let pass = 0; pass < MAX_PASSES; pass++) {
    let moved = false;
    for (const p of order) {
      const from = at.get(p.postingId)!;
      const to = choose(p, from);
      if (to === from) continue;
      if (from !== null) members.get(from)!.delete(p.postingId);
      members.get(to)!.set(p.postingId, p.print);
      at.set(p.postingId, to);
      moved = true;
    }
    if (!moved) break;
  }

  const jobOf = new Map(order.map((p) => [p.postingId, at.get(p.postingId)!]));
  const created = new Map<string, string>();
  for (const p of order) {
    const ref = jobOf.get(p.postingId)!;
    if (isNew(ref) && !created.has(ref)) created.set(ref, p.postingId);
  }
  const used = new Set(jobOf.values());
  return {
    jobOf,
    reopened: [...reopened].filter((id) => used.has(id)).sort((a, b) => (before(a, b) ? -1 : 1)),
    created,
  };
}
