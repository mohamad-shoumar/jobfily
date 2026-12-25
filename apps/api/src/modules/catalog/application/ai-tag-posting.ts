import type { Clock } from '../../../shared/clock.js';
import {
  type AiFallback,
  aiPassDone,
  codeTags,
  forStorage,
  nextUtcDay,
  sameStoredTags,
  type StoredTags,
  utcDay,
} from '../domain/tagger/stored-tags.js';
import { verdictFor } from '../domain/verdict.js';
import type { AiTagResult } from './ai-tagger/ai-tagger.js';
import { attachToJobs } from './attach-jobs.js';
import type { AiTagJob } from './ports/ai-tag-queue.js';
import type { CatalogStore } from './ports/catalog-store.js';
import type { DaySpend, Settlement, SpendLedger } from './ports/spend-ledger.js';
import { ModelUnavailableError, type ModelUsage } from './ports/tag-model.js';

/**
 * What one posting may cost before its calls run, held against the day's cap. The tune set's average
 * is about $0.0011 for a full read and $0.0002 for a title check (evals/tagger/README.md); this leaves
 * room for a long posting read with a cold prompt cache. The cap can be passed by at most what calls
 * in flight cost beyond this.
 */
export const RESERVE_USD_PER_POSTING = 0.005;

/** Why a posting kept its code tags over the cap. When it runs again is the queued job's start time. */
export const OVER_CAP_DETAIL =
  'the daily spend cap was reached; the job waits for the next UTC day';

/** The AI tagger as the job needs it (AiTagger fills it). */
export interface PostingTagger {
  readonly version: string;
  tag: (input: AiTagJob['input']) => Promise<AiTagResult>;
}

export interface AiTagPostingDeps {
  store: CatalogStore;
  tagger: PostingTagger;
  ledger: SpendLedger;
  clock: Clock;
  /** The UTC day's cap, in US dollars at API list price. */
  capUsd: number;
}

export type AiTagOutcome =
  | { outcome: 'stale'; reason: 'no_posting' | 'changed' | 'closed' }
  | { outcome: 'done_before' }
  | { outcome: 'deferred'; until: Date; day: DaySpend }
  | {
      outcome: 'tagged';
      /** False when the tags came out the same as the stored ones (nothing written). */
      written: boolean;
      fallback: AiFallback | null;
      /** Why, when there is a fallback. */
      fallbackDetail: string | null;
      verdictChanged: boolean;
      costUsd: number;
      day: string;
    };

/**
 * What one posting's read is charged against the cap: the costs the model reported. A call that
 * reported no cost, or a failed call (which may still have been billed), is charged the whole
 * reservation, or the reported cost when that is higher, so no call slips past the cap uncounted.
 */
export function chargeFor(
  result: { fallback: AiTagResult['fallback']; calls: readonly { usage: ModelUsage }[] },
  reservedUsd: number,
): Settlement {
  let reported = 0;
  let uncosted = result.fallback === 'model_error';
  const totals = { inputTokens: 0, cachedInputTokens: 0, outputTokens: 0 };
  for (const { usage } of result.calls) {
    if (usage.costUsd === undefined) uncosted = true;
    else reported += usage.costUsd;
    totals.inputTokens += usage.inputTokens;
    totals.cachedInputTokens += usage.cachedInputTokens;
    totals.outputTokens += usage.outputTokens;
  }
  // Rounded to the column's millionths, so a sum like 0.0002 + 0.001 is stored as written.
  const costUsd = Math.round((uncosted ? Math.max(reported, reservedUsd) : reported) * 1e6) / 1e6;
  return { costUsd, calls: result.calls.length, ...totals };
}

/**
 * One queued AI-tag job (ADR 012): the daily fetch has already stored the code tags; this reads the
 * posting with the model, under the daily spend cap, and stores the merged tags.
 *
 * - The tags are written only while the posting's content_hash still equals the one the job read (a
 *   posting that changed again is skipped: its own, newer job tags it), and only when they differ
 *   from the stored ones (data rule 3).
 * - Before a call, the posting's share of the day is reserved; over the cap there is no call, the
 *   code tags stay with the reason, and the job is queued again for 00:00 UTC the next day.
 * - A model no call can reach (ModelUnavailableError) is thrown on, with nothing written, and charged
 *   only for what the model answered before.
 * - When the model's role turns a posting into a developer posting, or out of one, its verdict follows.
 * - The posting's job follows in the same transaction (attach-jobs.ts): a developer posting with no
 *   job is attached, with the text the job carries; a job whose posting's tags changed is brought up
 *   to date; a posting that is no longer a developer posting leaves its job, which closes when
 *   nothing else keeps it open.
 */
export class AiTagPosting {
  constructor(private readonly deps: AiTagPostingDeps) {}

  async execute(job: AiTagJob): Promise<AiTagOutcome> {
    const { store, tagger, ledger, clock, capUsd } = this.deps;
    const current = await store.tags.forTagging(job.postingId);
    const stale = this.staleness(current, job);
    if (stale) return stale;
    if (aiPassDone(current!.stored, job.contentHash, tagger.version)) {
      return { outcome: 'done_before' };
    }

    const now = clock.now();
    const day = utcDay(now);
    const reservation = await ledger.reserve({
      day,
      postingId: job.postingId,
      amountUsd: RESERVE_USD_PER_POSTING,
      capUsd,
      at: now,
    });
    if (reservation === null) return this.defer(job, now, current!.stored);

    let result: AiTagResult;
    try {
      result = await tagger.tag(job.input);
    } catch (error) {
      const unavailable = error instanceof ModelUnavailableError;
      const calls = unavailable ? error.calls : [];
      if (unavailable && calls.length === 0) await ledger.release(reservation.id);
      else {
        // Any other throw is a bug (the tagger catches failed calls): the call may have been billed.
        const fallback = unavailable ? null : 'model_error';
        const settlement = chargeFor({ fallback, calls }, reservation.amountUsd);
        await ledger.settle(reservation.id, settlement, clock.now());
      }
      throw error;
    }
    const charge = chargeFor(result, reservation.amountUsd);
    await ledger.settle(reservation.id, charge, clock.now());
    const next: StoredTags = {
      contentHash: job.contentHash,
      tags: forStorage(result.tags),
      taggerVersion: result.taggerVersion,
      aiPath: result.path,
      aiSources: result.sources,
      aiFallback: result.fallback,
      aiFallbackDetail: result.fallbackDetail,
    };
    const write = await this.writeIfCurrent(job, next, clock.now());
    if (write.outcome === 'stale') return write;
    return {
      outcome: 'tagged',
      written: write.written,
      fallback: result.fallback,
      fallbackDetail: result.fallbackDetail,
      verdictChanged: write.verdictChanged,
      costUsd: charge.costUsd,
      day,
    };
  }

  private staleness(
    current: Awaited<ReturnType<CatalogStore['tags']['forTagging']>>,
    job: AiTagJob,
  ): Extract<AiTagOutcome, { outcome: 'stale' }> | null {
    if (current === null) return { outcome: 'stale', reason: 'no_posting' };
    if (current.contentHash !== job.contentHash) return { outcome: 'stale', reason: 'changed' };
    if (!current.open) return { outcome: 'stale', reason: 'closed' };
    return null;
  }

  /** Over the cap: the stored tags (or the code tags) stay, the reason is stored, the job waits a day. */
  private async defer(job: AiTagJob, now: Date, stored: StoredTags | null): Promise<AiTagOutcome> {
    const until = nextUtcDay(now);
    const base =
      stored && stored.contentHash === job.contentHash
        ? stored
        : codeTags(job.contentHash, job.input);
    await this.writeIfCurrent(
      job,
      {
        ...base,
        aiFallback: 'over_cap',
        // No date in it: a posting held back for days is then written once, not once a day.
        aiFallbackDetail: OVER_CAP_DETAIL,
      },
      now,
    );
    await this.deps.store.aiTagQueue.defer(job, until);
    return { outcome: 'deferred', until, day: await this.deps.ledger.total(utcDay(now)) };
  }

  /** Writes the tags, and the verdict when it flips, while the posting still holds the content read. */
  private writeIfCurrent(
    job: AiTagJob,
    next: StoredTags,
    at: Date,
  ): Promise<
    | Extract<AiTagOutcome, { outcome: 'stale' }>
    | { outcome: 'ok'; written: boolean; verdictChanged: boolean }
  > {
    return this.deps.store.transaction(async (repos) => {
      const current = await repos.tags.forTagging(job.postingId, { lock: true });
      const stale = this.staleness(current, job);
      if (stale) return stale;
      const posting = current!;
      const written = posting.stored === null || !sameStoredTags(posting.stored, next);
      if (written) await repos.tags.save([{ postingId: job.postingId, tags: next }], at);

      const verdict = verdictFor(next.tags.role);
      const verdictChanged = verdict.verdict !== posting.verdict;
      const left = verdictChanged
        ? await repos.postings.setVerdict(job.postingId, verdict.verdict, verdict.reason)
        : null;
      const attach = verdict.verdict === 'developer' && (posting.jobId === null || written);
      if (attach || left !== null) {
        await attachToJobs(
          repos,
          {
            inHand: attach
              ? [
                  {
                    postingId: job.postingId,
                    boardId: posting.boardId,
                    companyId: posting.companyId,
                    companyName: posting.companyName,
                    input: job.input,
                    postedAt: job.postedAt ? new Date(job.postedAt) : null,
                    tags: next,
                  },
                ]
              : [],
            touched: left === null ? [] : [left],
          },
          at,
        );
      }
      return { outcome: 'ok', written, verdictChanged };
    });
  }
}
