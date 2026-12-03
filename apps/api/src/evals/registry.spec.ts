import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import recorded from '../modules/catalog/application/ai-tagger/__fixtures__/deepseek-replies-2026-12-03.json' with { type: 'json' };
import { readPrompt, titlePrompt } from '../modules/catalog/application/ai-tagger/prompts.js';
import dedupPairs from '../modules/catalog/domain/dedup/__fixtures__/tune-pairs.json' with { type: 'json' };
import { openingPrint, sameOpening } from '../modules/catalog/domain/dedup/same-opening.js';
import iosPosting from '../modules/catalog/domain/tagger/__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import { CLAUDE_TAG_MODEL } from '../modules/catalog/infrastructure/ai/claude-cli-tag-model.js';
import { RecordedTagModel } from '../modules/catalog/infrastructure/ai/recorded-tag-model.js';
import type { AiTargetOptions, PostingInput } from './contracts.js';
import { AI_REPLIES_FILE, registry } from './registry.js';

// The real eval wiring of the AI tagger, over a replies file written here from recorded real model
// replies (application/ai-tagger/__fixtures__). No network, and no model is started.

const ios: PostingInput = {
  ats: 'ashby',
  board: 'proto-town',
  externalId: '07f1c6dd-90e5-43da-a111-4032835db16c',
  url: 'https://jobs.ashbyhq.com/proto-town/07f1c6dd-90e5-43da-a111-4032835db16c',
  title: iosPosting.title,
  locationText: iosPosting.locationText,
  descriptionText: iosPosting.descriptionText,
};

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jobfily-ai-eval-'));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const options = (overrides: Partial<AiTargetOptions> = {}): AiTargetOptions => ({
  mode: 'ai',
  repliesDir: dir,
  record: false,
  maxUsd: 1,
  env: {},
  ...overrides,
});

/** Writes the recorded real replies for the iOS posting's full read and title check. */
async function recordIos() {
  const file = join(dir, AI_REPLIES_FILE);
  // with a cost figure, as the live CLI model reports one with every reply
  const replies = [recorded.replies['ios-read'], recorded.replies['yes-title']].map((r) => ({
    ...r,
    usage: { ...r.usage, costUsd: 0.0001 },
  }));
  const live = { name: CLAUDE_TAG_MODEL, complete: async () => replies.shift()! };
  const recorder = new RecordedTagModel({ file, model: CLAUDE_TAG_MODEL, live });
  await recorder.complete(readPrompt(ios));
  await recorder.complete(titlePrompt(ios.title));
}

describe('the AI tagger in pnpm eval tagger', () => {
  it('replays recorded replies through the production tagger and reports how each posting was routed', async () => {
    await recordIos();
    const target = registry.aiTagger!(options());
    const answer = (await target.tag(ios)) as Record<string, unknown>;
    expect(answer.role).toEqual({ value: 'mobile', evidence: 'iOS Developer' });
    expect(answer.path).toBe('full_read');
    expect(answer.auditTitle).toBe('developer');
    expect(target.finish().cannotRun).toBeNull();
  });

  it('a reply missing from the recording stops the run and says how to record it', async () => {
    const target = registry.aiTagger!(options());
    await target.tag(ios);
    const { cannotRun } = target.finish();
    expect(cannotRun).toContain('missing from');
    expect(cannotRun).toContain('--record');
  });

  it('replies are recorded per prompt version and model, and the model is Claude Haiku', () => {
    expect(AI_REPLIES_FILE).toMatch(/^v\d+-claude-haiku-5-5\.jsonl$/);
    expect(registry.aiTagger!(options()).title).toContain('claude-haiku-5-5');
  });

  it('--record needs no key in the environment: it records through the Claude Code CLI', () => {
    const target = registry.aiTagger!(options({ record: true, env: {} }));
    expect(target.costSource).toMatch(/API list-price equivalent/);
    expect(target.finish().cannotRun).toBeNull();
  });

  it('a missing reply says how to record it with the CLI', async () => {
    const target = registry.aiTagger!(options());
    await target.tag(ios);
    expect(target.finish().cannotRun).toContain('Claude Code CLI');
  });

  it('ai-only gives the posting a full read with no title check', async () => {
    await recordIos();
    const target = registry.aiTagger!(options({ mode: 'ai-only' }));
    const answer = (await target.tag(ios)) as Record<string, unknown>;
    expect(answer.path).toBe('full_read');
    expect(answer.auditTitle).toBeUndefined();
  });
});

describe('the pair rule in pnpm eval dedup', () => {
  // Real postings from the eval 5 tune split (domain/dedup/__fixtures__/tune-pairs.json).
  const tunePair = (id: string) => dedupPairs.pairs.find((p) => p.id === id)!;

  it('is the domain rule, with the board slug as the company and ats/slug as the board', () => {
    const { a, b } = tunePair('pair-271');
    const print = (p: PostingInput) =>
      openingPrint({
        company: p.board,
        board: `${p.ats}/${p.board}`,
        title: p.title,
        locationText: p.locationText,
        descriptionText: p.descriptionText,
      });
    for (const id of ['pair-011', 'pair-024', 'pair-271', 'pair-289', 'pair2-063', 'pair-239']) {
      const pair = tunePair(id) as { a: PostingInput; b: PostingInput };
      expect(registry.sameOpening!(pair.a, pair.b)).toBe(sameOpening(print(pair.a), print(pair.b)));
    }
    // Kalshi's SRE on Greenhouse and Ashby: two boards, so the two-board threshold applies.
    expect(registry.sameOpening!(a as PostingInput, b as PostingInput)).toBe(true);
  });

  it('one slug on two ATSs is two boards; two slugs are two companies', () => {
    const { a } = tunePair('pair-024') as { a: PostingInput };
    expect(registry.sameOpening!(a, { ...a, externalId: 'x' })).toBe(true);
    // Half of the text: too little for one board, enough for two boards of one company...
    const half = {
      ...a,
      descriptionText: a.descriptionText.slice(0, a.descriptionText.length / 2),
    };
    expect(registry.sameOpening!(a, half)).toBe(false);
    expect(registry.sameOpening!(a, { ...half, ats: 'lever' })).toBe(true);
    // ...and a copy under another company's slug is another company's job.
    expect(registry.sameOpening!(a, { ...a, board: 'other-board' })).toBe(false);
  });
});
