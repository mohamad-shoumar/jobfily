import { beforeEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../shared/clock.js';
import iosPosting from '../domain/tagger/__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import {
  CODE_TAGGER_VERSION,
  codeTags,
  forStorage,
  type StoredTags,
} from '../domain/tagger/stored-tags.js';
import { tagPosting } from '../domain/tagger/tag-posting.js';
import { type OpeningPrint, openingTitleOfKey } from '../domain/dedup/same-opening.js';
import type { TaggerInput } from '../domain/tagger/types.js';
import type { PostingVerdict } from '../domain/verdict.js';
import recorded from './ai-tagger/__fixtures__/deepseek-replies-2026-12-03.json' with { type: 'json' };
import { AiTagger } from './ai-tagger/ai-tagger.js';
import { PROMPT_VERSION } from './ai-tagger/prompts.js';
import { AiTagPosting, chargeFor, RESERVE_USD_PER_POSTING } from './ai-tag-posting.js';
import type { AiTagJob, AiTagQueue } from './ports/ai-tag-queue.js';
import type {
  CatalogRepositories,
  CatalogStore,
  PostingForTagging,
} from './ports/catalog-store.js';
import type { DaySpend, Reservation, Settlement, SpendLedger } from './ports/spend-ledger.js';
import { type ModelReply, ModelUnavailableError, type TagModel } from './ports/tag-model.js';

// The model is the one outside service: it is stood in for by recorded real DeepSeek replies
// (ai-tagger/__fixtures__/deepseek-replies-2026-12-03.json) to the iOS Developer posting
// (domain/tagger/__fixtures__/ios-developer-proto-town.json). The store, queue and ledger are small
// in-memory versions of our ports; their Postgres and pg-boss versions have integration tests.

const ios: TaggerInput = {
  title: iosPosting.title,
  locationText: iosPosting.locationText,
  descriptionText: iosPosting.descriptionText,
};
const HASH = 'v1:ios';
const NOW = new Date('2026-12-03T17:45:00Z');
const TOMORROW = new Date('2026-12-04T00:00:00Z');
const AI_VERSION = `${CODE_TAGGER_VERSION}+claude-haiku-5-5/prompt-${PROMPT_VERSION}`;

/** The recorded read, with the cost the Claude CLI would report added by hand. */
const IOS_READ: ModelReply = {
  content: recorded.replies['ios-read'].content,
  usage: { ...recorded.replies['ios-read'].usage, costUsd: 0.0011 },
};

class Model implements TagModel {
  readonly name = 'claude-haiku-5-5';
  calls = 0;
  constructor(private readonly answers: (ModelReply | Error)[]) {}
  async complete(): Promise<ModelReply> {
    this.calls++;
    const answer = this.answers.shift();
    if (answer === undefined) throw new Error('no more replies');
    if (answer instanceof Error) throw answer;
    return answer;
  }
}

class Ledger implements SpendLedger {
  reservations: (Reservation & { settled?: Settlement })[] = [];
  constructor(public refuse = false) {}
  async reserve(request: { day: string; amountUsd: number }): Promise<Reservation | null> {
    if (this.refuse) return null;
    const r = { id: String(this.reservations.length + 1), ...request };
    this.reservations.push(r);
    return r;
  }
  async settle(id: string, settlement: Settlement): Promise<void> {
    this.reservations.find((r) => r.id === id)!.settled = settlement;
  }
  async release(id: string): Promise<void> {
    this.reservations = this.reservations.filter((r) => r.id !== id);
  }
  async total(day: string): Promise<DaySpend> {
    return { day, spentUsd: 0.05, postings: this.reservations.length, calls: 0 };
  }
}

interface Posting {
  contentHash: string;
  open: boolean;
  verdict: PostingVerdict;
  verdictReason: string;
  jobId: string | null;
  stored: StoredTags | null;
}

/** Our catalog ports in memory: just what the use case calls. */
class Store implements CatalogStore {
  rows = new Map<string, Posting>();
  writes = 0;
  deferred: { job: AiTagJob; until: Date }[] = [];
  closedJobs: string[] = [];
  /** Jobs by id: their key and status (the attach step's rules have integration tests). */
  jobRows = new Map<string, { key: string; status: 'open' | 'closed' }>();

  readonly boards = {} as CatalogStore['boards'];
  readonly postings = {
    setVerdict: async (postingId: string, verdict: PostingVerdict, reason: string) => {
      const p = this.rows.get(postingId)!;
      const left = verdict === 'developer' ? null : p.jobId;
      Object.assign(p, { verdict, verdictReason: reason, jobId: left === null ? p.jobId : null });
      return left;
    },
    lockForAttach: async (ids: string[]) =>
      new Map(
        ids.map((id) => [
          id,
          { jobId: this.rows.get(id)!.jobId, key: this.printOf(id)?.key ?? null },
        ]),
      ),
    setJobs: async (moves: { postingId: string; jobId: string }[]) => {
      for (const m of moves) this.rows.get(m.postingId)!.jobId = m.jobId;
    },
    savePrints: async (rows: { postingId: string; print: OpeningPrint }[]) => {
      for (const r of rows) this.prints.set(r.postingId, r.print);
    },
    openingsNear: async (near: { jobIds: string[]; titles: string[]; requisitions: string[] }) =>
      [...this.rows]
        .filter(
          ([, p]) => p.open && p.jobId !== null && this.jobRows.get(p.jobId)?.status === 'open',
        )
        .filter(
          ([id, p]) =>
            near.jobIds.includes(p.jobId!) ||
            near.titles.includes(openingTitleOfKey(this.printOf(id)?.key ?? '')) ||
            (this.printOf(id)?.requisitions ?? []).some((r) => near.requisitions.includes(r)),
        )
        .map(([id, p]) => ({
          postingId: id,
          jobId: p.jobId!,
          jobKey: this.jobRows.get(p.jobId!)!.key,
          print: this.printOf(id),
        })),
  } as unknown as CatalogStore['postings'];
  /** Each posting's stored print, as the attach step wrote it. */
  prints = new Map<string, OpeningPrint>();
  printOf = (id: string): OpeningPrint | null => this.prints.get(id) ?? null;
  readonly jobs: CatalogStore['jobs'] = {
    lockCompanies: async () => undefined,
    find: async (ids) =>
      new Map(ids.flatMap((id) => (this.jobRows.has(id) ? [[id, this.jobRows.get(id)!]] : []))),
    create: async (jobs) =>
      jobs.map((j) => {
        const id = String(this.jobRows.size + 1);
        this.jobRows.set(id, { key: j.key, status: 'open' });
        return id;
      }),
    reopen: async (id) => {
      this.jobRows.get(id)!.status = 'open';
    },
    postingsOf: async (ids) =>
      new Map(
        ids.map((id) => [
          id,
          [...this.rows]
            .filter(([, p]) => p.jobId === id && p.open && p.stored !== null)
            .map(([postingId, p]) => ({ postingId, taggedAt: NOW, stored: p.stored! })),
        ]),
      ),
    update: async () => true,
    closeWhereNoOpenPosting: async (ids) => {
      this.closedJobs.push(...ids);
      return ids.length;
    },
  };
  readonly tags: CatalogStore['tags'] = {
    forTagging: async (postingId): Promise<PostingForTagging | null> => {
      const p = this.rows.get(postingId);
      if (!p) return null;
      const { contentHash, open, verdict, jobId, stored } = p;
      return {
        id: postingId,
        contentHash,
        open,
        verdict,
        jobId,
        boardId: '1',
        companyId: '1',
        companyName: 'Proto Town',
        stored,
      };
    },
    save: async (rows) => {
      for (const row of rows) {
        this.writes++;
        this.rows.get(row.postingId)!.stored = row.tags;
      }
    },
    aiPasses: async () => new Map(),
    storedFor: async (ids) =>
      new Map(
        ids.flatMap((id) => (this.rows.get(id)?.stored ? [[id, this.rows.get(id)!.stored!]] : [])),
      ),
  };
  readonly userWork: CatalogRepositories['userWork'] = { carry: async () => {} };
  readonly aiTagQueue: AiTagQueue = {
    enqueue: async (jobs) => jobs.length,
    defer: async (job, until) => {
      this.deferred.push({ job, until });
    },
  };

  transaction<T>(work: (r: CatalogRepositories) => Promise<T>): Promise<T> {
    return work(this);
  }
}

describe('AiTagPosting: one queued AI-tag job', () => {
  let store: Store;
  let ledger: Ledger;
  const clock: Clock = { now: () => new Date(NOW) };
  const job: AiTagJob = { postingId: '7', contentHash: HASH, input: ios };

  const run = (model: Model, capUsd = 1) =>
    new AiTagPosting({
      store,
      tagger: new AiTagger(model),
      ledger,
      clock,
      capUsd,
    }).execute(job);

  beforeEach(() => {
    store = new Store();
    ledger = new Ledger();
    store.rows.set('7', {
      contentHash: HASH,
      open: true,
      verdict: 'developer',
      verdictReason: 'mobile: "iOS Developer"',
      jobId: null,
      stored: codeTags(HASH, ios),
    });
  });

  it("the model's checked tags replace the code tags, with the tagger version, path and each field's source", async () => {
    const outcome = await run(new Model([IOS_READ]));
    expect(outcome).toMatchObject({ outcome: 'tagged', written: true, fallback: null });
    const stored = store.rows.get('7')!.stored!;
    expect(stored.taggerVersion).toBe(AI_VERSION);
    expect(stored.aiPath).toBe('full_read');
    expect(stored.tags.yearsMin).toEqual({
      value: 3,
      evidence: '3+ years of native iOS development',
    });
    expect(stored.aiSources?.yearsMin).toBe('model');
    expect(stored.aiFallback).toBeNull();
  });

  it('the cost the model reported is settled against the reservation made before the call', async () => {
    await run(new Model([IOS_READ]));
    expect(ledger.reservations).toHaveLength(1);
    expect(ledger.reservations[0]).toMatchObject({
      day: '2026-12-03',
      amountUsd: RESERVE_USD_PER_POSTING,
    });
    expect(ledger.reservations[0]!.settled).toEqual({
      costUsd: 0.0011,
      calls: 1,
      inputTokens: 2460,
      cachedInputTokens: 0,
      outputTokens: 135,
    });
  });

  it('a posting whose content changed since the job was queued is skipped: no model call, no spend, no write', async () => {
    store.rows.get('7')!.contentHash = 'v1:newer';
    const model = new Model([IOS_READ]);
    expect(await run(model)).toEqual({ outcome: 'stale', reason: 'changed' });
    expect(model.calls).toBe(0);
    expect(ledger.reservations).toHaveLength(0);
    expect(store.writes).toBe(0);
  });

  it('a posting closed since the job was queued, or gone, is skipped', async () => {
    store.rows.get('7')!.open = false;
    expect(await run(new Model([IOS_READ]))).toEqual({ outcome: 'stale', reason: 'closed' });
    store.rows.delete('7');
    expect(await run(new Model([IOS_READ]))).toEqual({ outcome: 'stale', reason: 'no_posting' });
  });

  it('a posting the same model and prompt already read at this hash is not read again (a repeat job costs nothing)', async () => {
    await run(new Model([IOS_READ]));
    const again = new Model([IOS_READ]);
    expect(await run(again)).toEqual({ outcome: 'done_before' });
    expect(again.calls).toBe(0);
    expect(ledger.reservations).toHaveLength(1);
  });

  it('a failed call keeps the code tags and stores why; the reservation is charged, since the call may have cost', async () => {
    const outcome = await run(new Model([new Error('claude timed out after 120000 ms')]));
    expect(outcome).toMatchObject({
      outcome: 'tagged',
      fallback: 'model_error',
      fallbackDetail: 'Error: claude timed out after 120000 ms',
    });
    const stored = store.rows.get('7')!.stored!;
    expect(stored.tags).toEqual(forStorage(tagPosting(ios)));
    expect(stored.aiFallback).toBe('model_error');
    expect(stored.aiFallbackDetail).toBe('Error: claude timed out after 120000 ms');
    expect(ledger.reservations[0]!.settled!.costUsd).toBe(RESERVE_USD_PER_POSTING);
  });

  it('a model no call can reach (signed out) stops the job: nothing written, and nothing charged for a read never made', async () => {
    const down = new ModelUnavailableError('claude is not signed in');
    await expect(run(new Model([down]))).rejects.toBe(down);
    expect(store.writes).toBe(0);
    expect(store.rows.get('7')!.stored).toEqual(codeTags(HASH, ios));
    expect(ledger.reservations).toEqual([]);
  });

  it('out of reach after a first answer: what that one cost stays on the day', async () => {
    const usage = { inputTokens: 900, cachedInputTokens: 0, outputTokens: 9, costUsd: 0.0002 };
    const down = new ModelUnavailableError('the usage limit is reached', [{ usage }]);
    const tagger = { version: AI_VERSION, tag: () => Promise.reject(down) };
    await expect(
      new AiTagPosting({ store, tagger, ledger, clock, capUsd: 1 }).execute(job),
    ).rejects.toBe(down);
    expect(store.writes).toBe(0);
    expect(ledger.reservations).toMatchObject([
      { settled: { costUsd: 0.0002, calls: 1, inputTokens: 900, outputTokens: 9 } },
    ]);
  });

  it('tags that come out the same as the stored ones are not written again (data rule 3)', async () => {
    await run(new Model([new Error('down')]));
    expect(store.writes).toBe(1);
    // A failed call is asked again; it fails the same way, so the row would not change.
    const outcome = await run(new Model([new Error('down')]));
    expect(outcome).toMatchObject({ outcome: 'tagged', written: false });
    expect(store.writes).toBe(1);
  });

  it('over the cap: no call, the code tags stay, the reason is stored, and the job waits for 00:00 UTC tomorrow', async () => {
    ledger.refuse = true;
    const model = new Model([IOS_READ]);
    const outcome = await run(model, 0.05);
    expect(outcome).toMatchObject({ outcome: 'deferred', until: TOMORROW });
    expect(model.calls).toBe(0);
    const stored = store.rows.get('7')!.stored!;
    expect(stored.tags).toEqual(codeTags(HASH, ios).tags);
    expect(stored.taggerVersion).toBe(CODE_TAGGER_VERSION);
    expect(stored.aiFallback).toBe('over_cap');
    expect(stored.aiFallbackDetail).toBe(
      'the daily spend cap was reached; the job waits for the next UTC day',
    );
    expect(store.deferred).toEqual([{ job, until: TOMORROW }]);
  });

  it('a second deferral of the same posting on the same day writes nothing new', async () => {
    ledger.refuse = true;
    await run(new Model([]), 0.05);
    await run(new Model([]), 0.05);
    expect(store.writes).toBe(1);
    expect(store.deferred).toHaveLength(2);
  });

  it('a posting held back by the cap day after day is written once, not once a day (data rule 3)', async () => {
    ledger.refuse = true;
    let now = NOW;
    const deferAt = () =>
      new AiTagPosting({
        store,
        tagger: new AiTagger(new Model([])),
        ledger,
        clock: { now: () => new Date(now) },
        capUsd: 0.05,
      }).execute(job);
    await deferAt();
    now = new Date('2026-12-04T00:00:05Z');
    await deferAt();
    now = new Date('2026-12-05T00:00:05Z');
    await deferAt();
    expect(store.writes).toBe(1);
    expect(store.deferred.map((d) => d.until.toISOString())).toEqual([
      '2026-12-04T00:00:00.000Z',
      '2026-12-05T00:00:00.000Z',
      '2026-12-06T00:00:00.000Z',
    ]);
  });

  it('a posting the code called not a developer job, which the model reads as one, becomes a developer posting', async () => {
    Object.assign(store.rows.get('7')!, {
      verdict: 'not_developer',
      verdictReason: 'not a developer role (the tagger quoted no words)',
    });
    const outcome = await run(new Model([IOS_READ]));
    expect(outcome).toMatchObject({ outcome: 'tagged', verdictChanged: true });
    expect(store.rows.get('7')!.verdict).toBe('developer');
    expect(store.rows.get('7')!.verdictReason).toBe('mobile: "iOS Developer"');
  });
});

describe('chargeFor: what one posting read costs against the cap', () => {
  const usage = (costUsd?: number) => ({
    inputTokens: 100,
    cachedInputTokens: 40,
    outputTokens: 10,
    ...(costUsd === undefined ? {} : { costUsd }),
  });

  it('the sum of the costs the model reported, and the tokens of every call', () => {
    expect(
      chargeFor(
        { fallback: null, calls: [{ usage: usage(0.0002) }, { usage: usage(0.001) }] },
        0.005,
      ),
    ).toEqual({
      costUsd: 0.0012,
      calls: 2,
      inputTokens: 200,
      cachedInputTokens: 80,
      outputTokens: 20,
    });
  });

  it('a call with no reported cost is charged the whole reservation, so it never slips past the cap', () => {
    expect(
      chargeFor({ fallback: null, calls: [{ usage: usage(0.0002) }, { usage: usage() }] }, 0.005)
        .costUsd,
    ).toBe(0.005);
  });

  it('a failed call is charged the whole reservation, or the reported cost when that is higher', () => {
    expect(chargeFor({ fallback: 'model_error', calls: [] }, 0.005).costUsd).toBe(0.005);
    expect(
      chargeFor({ fallback: 'model_error', calls: [{ usage: usage(0.009) }] }, 0.005).costUsd,
    ).toBe(0.009);
  });
});
