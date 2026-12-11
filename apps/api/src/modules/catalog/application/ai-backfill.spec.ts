import { describe, expect, it } from 'vitest';
import { AiBackfill, type AiBackfillPlan, HeldAiTagJobs } from './ai-backfill.js';
import type { AiTagOutcome } from './ai-tag-posting.js';
import type { FetchBoardResult } from './fetch-board.js';
import type { AiTagJob } from './ports/ai-tag-queue.js';

// When a run gives up, and how many postings it reads at once. The fetch and the posting's read are
// small stand-ins here; the same run over real Postgres is in ai-backfill.int.spec.ts.

const job = (n: number): AiTagJob => ({
  postingId: String(n),
  contentHash: `v1:${n}`,
  input: { title: 'Backend Engineer', locationText: null, descriptionText: '' },
});
const tagged = (fallbackDetail: string | null): AiTagOutcome => ({
  outcome: 'tagged',
  written: true,
  fallback: fallbackDetail === null ? null : 'model_error',
  fallbackDetail,
  verdictChanged: false,
  costUsd: 0.001,
  day: '2026-12-03',
});
const TIMEOUT = 'TagModelError: claude timed out after 120000 ms';

/** One board with `postings` unread postings, each read by `read`. */
function backfill(postings: number, read: (n: number) => Promise<AiTagOutcome>) {
  const held = new HeldAiTagJobs();
  const plan: AiBackfillPlan = {
    since: new Date(0),
    boardIds: ['1'],
    developer: postings,
    notDeveloper: 0,
    estimateUsd: 0,
  };
  const run = new AiBackfill({
    postings: { awaitingAiRead: async () => [] },
    fetchBoard: {
      execute: async () => {
        await held.enqueue(Array.from({ length: postings }, (_, i) => job(i + 1)));
        return { outcome: 'fetched' } as FetchBoardResult;
      },
    },
    held,
    tagPosting: { execute: (j) => read(Number(j.postingId)) },
    clock: { now: () => new Date(0) },
    aiVersion: 'v',
    log: () => {},
  });
  return (concurrency: number) =>
    run.run(plan, { limit: null, concurrency, signal: new AbortController().signal });
}

describe('AiBackfill: giving up', () => {
  it('five failed calls in a row stop the run with the last reason', async () => {
    const report = await backfill(20, async () => tagged(TIMEOUT))(1);
    expect(report).toMatchObject({ stop: 'failing', reason: TIMEOUT, read: 0, failed: 5 });
  });

  it('a posting read in between starts the count again', async () => {
    const report = await backfill(20, async (n) => tagged(n % 5 === 0 ? null : TIMEOUT))(1);
    expect(report).toMatchObject({ stop: 'done', read: 4, failed: 16 });
  });

  it('any other error ends the run once the postings being read are done, and is thrown', async () => {
    const finished: number[] = [];
    const run = backfill(20, async (n) => {
      if (n === 1) throw new Error('database gone');
      await new Promise((r) => setTimeout(r, 20));
      finished.push(n);
      return tagged(null);
    });
    await expect(run(3)).rejects.toThrow('database gone');
    expect(finished.sort()).toEqual([2, 3]);
  });
});

describe('AiBackfill: reading several at once', () => {
  it('reads as many postings at once as asked, each one once', async () => {
    let now = 0;
    let most = 0;
    const seen: number[] = [];
    const run = backfill(12, async (n) => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 5));
      now--;
      seen.push(n);
      return tagged(null);
    });
    expect(await run(4)).toMatchObject({ stop: 'done', read: 12 });
    expect(most).toBe(4);
    expect(new Set(seen).size).toBe(12);
  });
});
