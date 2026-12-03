import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ModelPrompt, ModelReply, TagModel } from '../../application/ports/tag-model.js';
import recorded from '../../application/ai-tagger/__fixtures__/deepseek-replies-2026-12-03.json' with { type: 'json' };
import { MissingReplyError, RecordedTagModel } from './recorded-tag-model.js';

// The live model is the outside service; it is stood in for by a recorded real model reply (from an
// earlier provider; the recorder treats every model alike). COSTED adds the cost figure a provider
// such as the Claude Code CLI reports with each reply.
const REAL: ModelReply = recorded.replies['ios-read'];
const COSTED: ModelReply = { ...REAL, usage: { ...REAL.usage, costUsd: 0.0002 } };
const PROMPT: ModelPrompt = {
  system: 'Tag the posting.',
  user: '<posting>iOS Developer</posting>',
  maxOutputTokens: 2000,
};

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'jobfily-replies-'));
  file = join(dir, 'replies', 'v1-deepseek-flash.jsonl');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function live(reply: ModelReply = REAL): TagModel & { calls: number } {
  const model = {
    name: 'deepseek-flash',
    calls: 0,
    complete: async () => {
      model.calls += 1;
      return reply;
    },
  };
  return model;
}

describe('RecordedTagModel', () => {
  it('records a live reply on a miss, then replays it with no live model', async () => {
    const recorder = new RecordedTagModel({ file, model: 'deepseek-flash', live: live() });
    expect(await recorder.complete(PROMPT)).toEqual(REAL);
    expect(recorder.stats.recorded).toBe(1);

    const replay = new RecordedTagModel({ file, model: 'deepseek-flash' });
    expect(await replay.complete(PROMPT)).toEqual(REAL);
    expect(replay.stats).toMatchObject({ served: 1, missing: 0, recorded: 0 });
  });

  it('a missing reply throws instead of calling a model, and is counted', async () => {
    const replay = new RecordedTagModel({ file, model: 'deepseek-flash' });
    await expect(replay.complete(PROMPT)).rejects.toBeInstanceOf(MissingReplyError);
    expect(replay.stats.missing).toBe(1);
  });

  it('a changed prompt, or another model, is a miss: replies are keyed by the exact prompt', async () => {
    await new RecordedTagModel({ file, model: 'deepseek-flash', live: live() }).complete(PROMPT);
    const replay = new RecordedTagModel({ file, model: 'deepseek-flash' });
    await expect(replay.complete({ ...PROMPT, system: 'Tag the posting!' })).rejects.toThrow();
    await expect(replay.complete({ ...PROMPT, maxOutputTokens: 1000 })).rejects.toThrow();
    const other = new RecordedTagModel({ file, model: 'deepseek-v4-pro' });
    await expect(other.complete(PROMPT)).rejects.toBeInstanceOf(MissingReplyError);
  });

  it('a recorded reply is never asked for again, even in record mode', async () => {
    const model = live();
    const recorder = new RecordedTagModel({ file, model: 'deepseek-flash', live: model });
    await recorder.complete(PROMPT);
    await recorder.complete(PROMPT);
    expect(model.calls).toBe(1);
    expect(readFileSync(file, 'utf8').trim().split('\n')).toHaveLength(1);
  });

  it('each line holds the prompt hash, the raw content and the tokens, and nothing about the request', async () => {
    await new RecordedTagModel({ file, model: 'deepseek-flash', live: live() }).complete(PROMPT);
    const line = JSON.parse(readFileSync(file, 'utf8'));
    expect(Object.keys(line).sort()).toEqual(['content', 'hash', 'usage']);
    expect(line.hash).toBe(RecordedTagModel.hash('deepseek-flash', PROMPT));
    expect(line.content).toBe(REAL.content);
  });

  it('stops calling the live model once the cost it reported reaches the spend cap', async () => {
    const model = live(COSTED);
    const recorder = new RecordedTagModel({
      file,
      model: 'deepseek-flash',
      live: model,
      maxUsd: 0.0003,
    });
    await recorder.complete(PROMPT);
    await recorder.complete({ ...PROMPT, user: 'a second posting' });
    await expect(recorder.complete({ ...PROMPT, user: 'a third posting' })).rejects.toThrow(
      /spend cap/,
    );
    expect(model.calls).toBe(2);
    expect(recorder.stats.spentUsd).toBeCloseTo(0.0004, 10);
  });

  it('keeps the reported cost in the recorded line', async () => {
    await new RecordedTagModel({ file, model: 'deepseek-flash', live: live(COSTED) }).complete(
      PROMPT,
    );
    const line = JSON.parse(readFileSync(file, 'utf8'));
    expect(line.usage.costUsd).toBe(0.0002);
    const replay = new RecordedTagModel({ file, model: 'deepseek-flash' });
    expect((await replay.complete(PROMPT)).usage.costUsd).toBe(0.0002);
  });

  it('a live reply with no cost figure stops further live calls, since the cap could not be kept', async () => {
    const model = live(REAL);
    const recorder = new RecordedTagModel({
      file,
      model: 'deepseek-flash',
      live: model,
      maxUsd: 1,
    });
    expect(await recorder.complete(PROMPT)).toEqual(REAL);
    await expect(recorder.complete({ ...PROMPT, user: 'another posting' })).rejects.toThrow(
      /reported no cost/,
    );
    expect(model.calls).toBe(1);
  });

  it('refuses a replies file with a line that is not a recorded reply', () => {
    writeFileSync(join(dir, 'bad.jsonl'), '{"hash":"abc","content":"x"}\n');
    expect(() => new RecordedTagModel({ file: join(dir, 'bad.jsonl'), model: 'm' })).toThrow(
      /bad\.jsonl:1 is not a recorded reply/,
    );
  });
});
