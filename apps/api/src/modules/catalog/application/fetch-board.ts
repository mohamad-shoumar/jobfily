import type { Clock } from '../../../shared/clock.js';
import { contentHash } from '../domain/content-hash.js';
import type { ParsedPosting } from '../domain/posting.js';
import { aiPassDone, codeTags } from '../domain/tagger/stored-tags.js';
import type { TaggerInput } from '../domain/tagger/types.js';
import { verdictFor } from '../domain/verdict.js';
import { type ParseFailure, parseEach } from './parse-each.js';
import type { HttpClient } from './ports/board-source.js';
import type { BoardSources } from './ports/board-sources.js';
import type { AiTagJob } from './ports/ai-tag-queue.js';
import type { CatalogStore, PostingToSave, StoredPosting } from './ports/catalog-store.js';

export const FETCH_BOARD_QUEUE = 'catalog.fetch-board';

export interface FetchBoardJob {
  boardId: string;
  /** ISO time: also queue the AI tagger for unchanged postings first seen since then (the backfill). */
  aiBackfillSince?: string;
}

export interface FetchBoardOptions {
  /** Also queue the AI tagger for unchanged open postings first seen since then that it has not read. */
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
      jobsClosed: number;
      /** Postings parse refused; one with a readable id is kept as it is, never closed. */
      unread: ParseFailure[];
      /** Ids listed twice in one reply; the first is used. */
      duplicates: string[];
      /** Developer postings saved without a job: the attach step (not built yet) picks them up. */
      awaitingAttach: number;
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
      const jobsToCheck = new Set<string>();
      let added = 0;
      let changed = 0;
      for (const [externalId, { posting, hash }] of listed) {
        const stored = open.get(externalId);
        if (stored?.contentHash === hash) continue;
        if (stored) changed++;
        else added++;
        const tags = codeTags(hash, posting);
        const verdict = verdictFor(tags.tags.role);
        // A posting that is no longer a developer posting leaves its job (the database refuses a
        // job on a not_developer posting); the job closes below if nothing else keeps it open.
        if (stored?.jobId && verdict.verdict !== 'developer') jobsToCheck.add(stored.jobId);
        toSave.push({
          externalId,
          url: posting.url,
          contentHash: hash,
          verdict: verdict.verdict,
          verdictReason: verdict.reason,
        });
        toTag.push({ externalId, posting, tags });
      }
      // TODO(E1.x attach): attaching developer postings to jobs waits for the dedup design. Until
      // then a new developer posting keeps job_id null, and a changed one keeps its job with the
      // job's tags unchanged. The attach step slots in here, inside this transaction.

      const missing = [...open.values()].filter(
        (p) => !listed.has(p.externalId) && !unreadIds.has(p.externalId),
      );
      const ids = await repos.postings.save(board.id, toSave, fetchedAt);
      await repos.tags.save(
        toTag.map((t) => ({ postingId: ids.get(t.externalId)!, tags: t.tags })),
        fetchedAt,
      );
      const aiJobs: AiTagJob[] = toTag.map((t) => ({
        postingId: ids.get(t.externalId)!,
        contentHash: t.tags.contentHash,
        input: taggerInput(t.posting),
      }));
      if (options.aiBackfillSince) {
        aiJobs.push(...(await this.backfill(repos, open, listed, options.aiBackfillSince)));
      }
      const aiQueued = await repos.aiTagQueue.enqueue(aiJobs);
      for (const jobId of await repos.postings.close(
        missing.map((p) => p.id),
        fetchedAt,
      )) {
        jobsToCheck.add(jobId);
      }
      const jobsClosed = await repos.jobs.closeWhereNoOpenPosting([...jobsToCheck], fetchedAt);
      await repos.boards.markFetched(board.id, fetchedAt);
      return {
        added,
        changed,
        unchanged: listed.size - added - changed,
        closed: missing.length,
        jobsClosed,
        awaitingAttach: toSave.filter(
          (p) => p.verdict === 'developer' && !open.get(p.externalId)?.jobId,
        ).length,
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
      .map((p) => ({
        postingId: p.id,
        contentHash: p.contentHash,
        input: taggerInput(listed.get(p.externalId)!.posting),
      }));
  }
}
