import type { Clock } from '../../../shared/clock.js';
import { contentHash } from '../domain/content-hash.js';
import type { ParsedPosting } from '../domain/posting.js';
import {
  aiPassDone,
  codeTags,
  fromOlderCodeRules,
  type StoredTags,
} from '../domain/tagger/stored-tags.js';
import type { TaggerInput } from '../domain/tagger/types.js';
import { verdictFor } from '../domain/verdict.js';
import { attachToJobs, type PostingInHand } from './attach-jobs.js';
import { type ParseFailure, parseEach } from './parse-each.js';
import type { HttpClient } from './ports/board-source.js';
import type { BoardSources } from './ports/board-sources.js';
import type { AiTagJob } from './ports/ai-tag-queue.js';
import type { CatalogStore, PostingToSave, StoredPosting } from './ports/catalog-store.js';

export const FETCH_BOARD_QUEUE = 'catalog.fetch-board';

export interface FetchBoardJob {
  boardId: string;
}

export interface FetchBoardOptions {
  /**
   * Also queue the AI tagger for unchanged open postings first seen since then that it has not read
   * (the backfill, ai-backfill.ts).
   */
  aiBackfillSince?: Date;
}

interface Timed {
  boardId: string;
  /** "ats/slug", for log lines. */
  board: string;
  /** Wall time of the whole fetch, for the performance report. */
  ms: number;
}

export type FetchBoardResult =
  | (Timed & {
      outcome: 'fetched';
      /** Postings in the board's reply. */
      listed: number;
      /** Not among the board's open postings: new, or closed before and listed again. */
      added: number;
      changed: number;
      /** Same content_hash: not written at all. */
      unchanged: number;
      closed: number;
      /** Developer postings given a job they did not point to before (new, moved, or waiting). */
      attached: number;
      jobsCreated: number;
      /** Closed jobs opened again because one of their own postings is listed again. */
      jobsReopened: number;
      /** Open jobs rewritten because their lead posting's tags, text or date changed. */
      jobsUpdated: number;
      jobsClosed: number;
      /** Postings parse refused; one with a readable id is kept as it is, never closed. */
      unread: ParseFailure[];
      /** Ids listed twice in one reply; the first is used. */
      duplicates: string[];
      /** AI-tag jobs queued (0 with the AI tagger off). */
      aiQueued: number;
    })
  | (Timed & { outcome: 'failed'; reason: string })
  | { outcome: 'no_board'; boardId: string };

export interface FetchBoardDeps {
  store: CatalogStore;
  sources: BoardSources;
  http: HttpClient;
  clock: Clock;
  /**
   * The AI tagger's version, so a backfill skips postings it already read; null when it is off.
   * Whether jobs are queued at all is the store's AI-tag queue: none when the tagger is off.
   */
  aiTaggerVersion: string | null;
}

const taggerInput = (p: ParsedPosting): TaggerInput => ({
  title: p.title,
  locationText: p.locationText,
  descriptionText: p.descriptionText,
});

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The daily fetch of one board. Writes only what changed (data rule 3): an unchanged posting
 * is not written at all, a new or changed one is tagged by the code rules and saved with its tags,
 * and one missing from a successful fetch is closed, with its job when no other posting keeps it
 * open. A failed fetch writes nothing, so a board that is down never reads as a board with no jobs.
 *
 * Each developer posting is attached to its job (attach-jobs.ts) in the same transaction, while the
 * text is in hand: new and changed ones, and unchanged ones that have no job yet (saved before the
 * attach step existed, or waiting for it) or no print (attached before the pair rule, migration
 * 0006), so a fetch also clears that backlog.
 *
 * Each new or changed posting is also queued for the AI tagger (ADR 012), in the same transaction,
 * so the posting and its job commit together; the model never slows or blocks the fetch.
 */
export class FetchBoard {
  constructor(private readonly deps: FetchBoardDeps) {}

  async execute(boardId: string, options: FetchBoardOptions = {}): Promise<FetchBoardResult> {
    const { store, sources, http, clock } = this.deps;
    const started = clock.now().getTime();
    const board = await store.boards.get(boardId);
    if (!board) return { outcome: 'no_board', boardId };
    const timed = (): Timed => ({
      boardId,
      board: `${board.ats}/${board.slug}`,
      ms: clock.now().getTime() - started,
    });

    const source = sources.for(board);
    let raws: unknown[];
    try {
      raws = source.postingsFrom(await http.getJson(source.boardUrl(board.slug)));
    } catch (error) {
      return { ...timed(), outcome: 'failed', reason: message(error) };
    }
    const fetchedAt = clock.now();

    const { postings, failures } = parseEach(source, board.slug, raws);
    // Still listed, only unreadable today: such a posting is neither closed nor rewritten.
    const unreadIds = new Set(
      failures.map((f) => source.externalIdOf(raws[f.index])).filter((id) => id !== null),
    );
    const listed = new Map<string, { posting: ParsedPosting; hash: string }>();
    const duplicates: string[] = [];
    for (const posting of postings) {
      if (listed.has(posting.externalId)) duplicates.push(posting.externalId);
      else listed.set(posting.externalId, { posting, hash: contentHash(posting) });
    }

    const counts = await store.transaction(async (repos) => {
      await repos.boards.lockForFetch(board.id);
      const open = new Map(
        (await repos.postings.openOnBoard(board.id)).map((p) => [p.externalId, p]),
      );

      const toSave: PostingToSave[] = [];
      const toTag: {
        externalId: string;
        posting: ParsedPosting;
        tags: ReturnType<typeof codeTags>;
      }[] = [];
      /**
       * Unchanged developer postings with no job, or with no print (attached before the pair rule):
       * attached below, as the text is in hand.
       */
      const waiting: StoredPosting[] = [];
      /** Of those to save: the text is the same, only the code rules changed since it was tagged. */
      const unchangedText = new Set<string>();
      const touched = new Set<string>();
      let added = 0;
      let changed = 0;
      for (const [externalId, { posting, hash }] of listed) {
        const stored = open.get(externalId);
        const same = stored?.contentHash === hash;
        if (same && !fromOlderCodeRules(stored.taggerVersion)) {
          if (stored.verdict === 'developer' && (stored.jobId === null || !stored.printed)) {
            waiting.push(stored);
          }
          continue;
        }
        if (same) unchangedText.add(externalId);
        else if (stored) changed++;
        else added++;
        const tags = codeTags(hash, posting);
        const verdict = verdictFor(tags.tags.role);
        toSave.push({
          externalId,
          url: posting.url,
          contentHash: hash,
          verdict: verdict.verdict,
          verdictReason: verdict.reason,
          postedAt: posting.postedAt,
        });
        toTag.push({ externalId, posting, tags });
      }

      const missing = [...open.values()].filter(
        (p) => !listed.has(p.externalId) && !unreadIds.has(p.externalId),
      );
      // A posting that is no longer a developer posting leaves its job (the database refuses a job
      // on a not_developer posting); the job closes below if nothing else keeps it open. Its job is
      // read under the row lock: the AI worker may have attached it since the board was read.
      const changedRows = toSave.flatMap((p) => open.get(p.externalId) ?? []);
      const jobsNow = await repos.postings.lockForAttach(changedRows.map((p) => p.id));
      for (const p of toSave) {
        const jobId = jobsNow.get(open.get(p.externalId)?.id ?? '')?.jobId ?? null;
        if (jobId !== null && p.verdict !== 'developer') touched.add(jobId);
      }
      const saved = await repos.postings.save(board.id, toSave, fetchedAt);
      const idOf = (externalId: string): string => saved.get(externalId)!.id;
      // A waiting posting keeps the tags it has at its content; one with none is tagged now.
      const waitingTags = await repos.tags.storedFor(waiting.map((p) => p.id));
      const untagged = waiting.filter((p) => waitingTags.get(p.id)?.contentHash !== p.contentHash);
      for (const p of untagged) {
        waitingTags.set(p.id, codeTags(p.contentHash, listed.get(p.externalId)!.posting));
      }
      await repos.tags.save(
        [
          ...toTag.map((t) => ({ postingId: idOf(t.externalId), tags: t.tags })),
          ...untagged.map((p) => ({ postingId: p.id, tags: waitingTags.get(p.id)! })),
        ],
        fetchedAt,
      );
      const newText = toTag.filter((t) => !unchangedText.has(t.externalId));
      const aiJobs: AiTagJob[] = newText.map((t) => ({
        postingId: idOf(t.externalId),
        contentHash: t.tags.contentHash,
        input: taggerInput(t.posting),
        postedAt: t.posting.postedAt?.toISOString() ?? null,
      }));
      if (options.aiBackfillSince) {
        aiJobs.push(...(await this.backfill(repos, open, listed, options.aiBackfillSince)));
      }
      const aiQueued = await repos.aiTagQueue.enqueue(aiJobs);
      for (const jobId of await repos.postings.close(
        missing.map((p) => p.id),
        fetchedAt,
      )) {
        touched.add(jobId);
      }

      const inHand = (postingId: string, posting: ParsedPosting, tags: StoredTags) => ({
        postingId,
        boardId: board.id,
        companyId: board.companyId,
        companyName: board.companyName,
        input: taggerInput(posting),
        postedAt: posting.postedAt,
        tags,
      });
      const attach = await attachToJobs(
        repos,
        {
          inHand: [
            ...toTag
              .filter((t) => verdictFor(t.tags.tags.role).verdict === 'developer')
              .map((t) => inHand(idOf(t.externalId), t.posting, t.tags)),
            ...waiting.map((p) =>
              inHand(p.id, listed.get(p.externalId)!.posting, waitingTags.get(p.id)!),
            ),
          ] satisfies PostingInHand[],
          touched: [...touched],
        },
        fetchedAt,
      );
      await repos.boards.markFetched(board.id, fetchedAt);
      return {
        added,
        changed,
        unchanged: listed.size - added - changed,
        closed: missing.length,
        attached: attach.attached,
        jobsCreated: attach.created,
        jobsReopened: attach.reopened,
        jobsUpdated: attach.updated,
        jobsClosed: attach.closed,
        aiQueued,
      };
    });

    return {
      ...timed(),
      outcome: 'fetched',
      listed: raws.length,
      ...counts,
      unread: failures,
      duplicates,
    };
  }

  /**
   * The backfill: unchanged open postings first seen since `since` that the model has not read at
   * their current content (or whose call failed, or waited on the cap), newest first.
   */
  private async backfill(
    repos: Parameters<Parameters<CatalogStore['transaction']>[0]>[0],
    open: Map<string, StoredPosting>,
    listed: Map<string, { posting: ParsedPosting; hash: string }>,
    since: Date,
  ): Promise<AiTagJob[]> {
    const candidates = [...open.values()]
      .filter((p) => listed.get(p.externalId)?.hash === p.contentHash)
      .filter((p) => p.firstSeen.getTime() >= since.getTime())
      .sort((a, b) => b.firstSeen.getTime() - a.firstSeen.getTime());
    const passes = await repos.tags.aiPasses(candidates.map((p) => p.id));
    const version = this.deps.aiTaggerVersion;
    return candidates
      .filter(
        (p) => version === null || !aiPassDone(passes.get(p.id) ?? null, p.contentHash, version),
      )
      .map((p) => {
        const posting = listed.get(p.externalId)!.posting;
        return {
          postingId: p.id,
          contentHash: p.contentHash,
          input: taggerInput(posting),
          postedAt: posting.postedAt?.toISOString() ?? null,
        };
      });
  }
}
