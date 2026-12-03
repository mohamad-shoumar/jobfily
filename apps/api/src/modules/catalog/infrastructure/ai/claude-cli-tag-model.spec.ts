import { existsSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AiTagger } from '../../application/ai-tagger/ai-tagger.js';
import { readPrompt } from '../../application/ai-tagger/prompts.js';
import type { ModelPrompt } from '../../application/ports/tag-model.js';
import cli from './__fixtures__/claude-cli-result-2026-12-03.json' with { type: 'json' };
import { CLAUDE_TAG_MODEL, ClaudeCliTagModel } from './claude-cli-tag-model.js';
import type { ProcessRequest, ProcessResult, ProcessRunner } from './process-runner.js';
import { TagModelError } from './tag-model-error.js';

// The Claude Code CLI is the outside service here. It is stood in for by a fake process runner that
// answers with a recorded real CLI result (__fixtures__/claude-cli-result-2026-12-03.json); the
// variants below change one field of it. The real runner is tested in process-runner.spec.ts.

const SECRET = 'posting-text-that-must-not-leak';
const PROMPT: ModelPrompt = {
  system: 'You tag one job posting.',
  user: `<posting>\nTitle: Staff Machine Learning Engineer, Radar\n${SECRET}\n</posting>`,
  maxOutputTokens: 2000,
};

const ok = (stdout: unknown = cli.stdout): ProcessResult => ({
  exitCode: 0,
  signal: null,
  stdout: typeof stdout === 'string' ? stdout : JSON.stringify(stdout),
  timedOut: false,
  tooLarge: false,
});

/** A fake runner: records each request (and whether its folder was empty), answers with `result`. */
function fake(result: ProcessResult | (() => never) = ok()) {
  const requests: (ProcessRequest & { cwdWasEmpty: boolean })[] = [];
  const run: ProcessRunner = async (request) => {
    requests.push({ ...request, cwdWasEmpty: readdirSync(request.cwd).length === 0 });
    return typeof result === 'function' ? result() : result;
  };
  return { run, requests };
}

const model = (result?: ProcessResult | (() => never)) => {
  const runner = fake(result);
  return { runner, model: new ClaudeCliTagModel({ run: runner.run, timeoutMs: 5_000 }) };
};

const variant = (change: Record<string, unknown>) => ok({ ...cli.stdout, ...change });

async function failure(result: ProcessResult | (() => never)): Promise<TagModelError> {
  const { model: m } = model(result);
  const error = await m.complete(PROMPT).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(TagModelError);
  return error as TagModelError;
}

describe('ClaudeCliTagModel: the call', () => {
  it('runs claude -p on Haiku with no tools, no MCP servers, no settings, no session and JSON output', async () => {
    const { model: m, runner } = model();
    await m.complete(PROMPT);
    const [request] = runner.requests;
    expect(request!.command).toBe('claude');
    expect(request!.args).toEqual([
      '-p',
      '--model',
      'haiku',
      '--tools',
      '',
      '--strict-mcp-config',
      '--setting-sources',
      '',
      '--disable-slash-commands',
      '--no-session-persistence',
      '--output-format',
      'json',
      '--system-prompt',
      PROMPT.system,
    ]);
  });

  it('sends the posting on stdin only, never as an argument', async () => {
    const { model: m, runner } = model();
    await m.complete(PROMPT);
    const [request] = runner.requests;
    expect(request!.stdin).toBe(PROMPT.user);
    expect(request!.args.join(' ')).not.toContain(SECRET);
  });

  it('runs in a new empty folder that is removed afterwards, so no project context is read', async () => {
    const { model: m, runner } = model();
    await m.complete(PROMPT);
    await m.complete(PROMPT);
    const [first, second] = runner.requests;
    expect(first!.cwdWasEmpty).toBe(true);
    expect(first!.cwd).not.toBe(second!.cwd);
    expect(existsSync(first!.cwd)).toBe(false);
  });

  it('the folder is removed when the call fails too', async () => {
    const { model: m, runner } = model({ ...ok(), exitCode: 1 });
    await expect(m.complete(PROMPT)).rejects.toThrow();
    expect(existsSync(runner.requests[0]!.cwd)).toBe(false);
  });

  it('caps the time and the size of the output', async () => {
    const { runner } = model();
    await new ClaudeCliTagModel({ run: runner.run, timeoutMs: 1234, maxOutputBytes: 99_999 })
      .complete(PROMPT)
      .catch(() => undefined);
    expect(runner.requests[0]).toMatchObject({ timeoutMs: 1234, maxOutputBytes: 99_999 });
  });

  it('is named after the model that answers, for the tagger version and the recorded replies', () => {
    expect(CLAUDE_TAG_MODEL).toBe('claude-haiku-5-5');
    expect(model().model.name).toBe(CLAUDE_TAG_MODEL);
  });
});

describe('ClaudeCliTagModel: the reply', () => {
  it("returns the model's text and its tokens, and the CLI's own cost figure", async () => {
    const reply = await model().model.complete(PROMPT);
    expect(reply.content).toBe(cli.stdout.result);
    expect(reply.usage).toEqual({
      // every input token: new, written to the cache and read from it
      inputTokens: 2 + 451 + 5662,
      cachedInputTokens: 5662,
      outputTokens: 177,
      costUsd: cli.stdout.total_cost_usd,
    });
  });

  it('refuses a reply from any model but the expected one', async () => {
    const other = { ...cli.stdout.modelUsage['claude-haiku-5-5'] };
    const error = await failure(variant({ modelUsage: { 'claude-opus-5-5': other } }));
    expect(error.message).toBe('answered by claude-opus-5-5, not claude-haiku-5-5');
  });

  it('refuses a reply that names no model', async () => {
    const error = await failure(variant({ modelUsage: {} }));
    expect(error.message).toBe('answered by no model, not claude-haiku-5-5');
  });

  it('refuses a reply the CLI marks as an error, naming only its kind and status', async () => {
    const error = await failure(
      variant({ is_error: true, subtype: 'error_during_execution', api_error_status: 529 }),
    );
    expect(error.message).toBe('claude reported an error (error_during_execution, API status 529)');
  });

  it('refuses a reply that did not finish', async () => {
    const error = await failure(variant({ stop_reason: 'max_tokens' }));
    expect(error.message).toBe('reply did not finish (max_tokens)');
  });

  it('refuses an empty reply', async () => {
    expect((await failure(variant({ result: '  ' }))).message).toBe('reply is empty');
  });

  it('refuses output that is not JSON, or JSON with no result or cost', async () => {
    expect((await failure(ok('Error: not logged in'))).message).toBe('claude output is not JSON');
    const { total_cost_usd: _, ...noCost } = cli.stdout;
    expect((await failure(ok(noCost))).message).toBe('claude output has no result');
    expect((await failure(variant({ type: 'assistant' }))).message).toBe(
      'claude output has no result',
    );
  });
});

describe('ClaudeCliTagModel: failures carry the exit status or reason, never the prompt or the reply', () => {
  const leaky = JSON.stringify({
    ...cli.stdout,
    is_error: true,
    subtype: 'error_during_execution',
    result: `${SECRET} in a reply`,
  });

  it('a non-zero exit', async () => {
    const error = await failure({ ...ok(leaky), exitCode: 1 });
    expect(error.message).toMatch(/^claude exited with status 1/);
    expect(error.message).not.toContain(SECRET);
    expect(error.cause).toBeUndefined();
  });

  it('a non-zero exit with JSON output names the error kind from it', async () => {
    const error = await failure({ ...ok(leaky), exitCode: 1 });
    expect(error.message).toBe('claude exited with status 1 (error_during_execution)');
  });

  it('a stop by a signal', async () => {
    const error = await failure({ ...ok(''), exitCode: null, signal: 'SIGTERM' });
    expect(error.message).toBe('claude was stopped by SIGTERM');
  });

  it('a timeout', async () => {
    const error = await failure({ ...ok(leaky), exitCode: null, timedOut: true });
    expect(error.message).toBe('claude timed out after 5000 ms');
  });

  it('output over the cap', async () => {
    const error = await failure({ ...ok(leaky), exitCode: null, tooLarge: true });
    expect(error.message).toBe('claude output over 1000000 bytes');
  });

  it('a CLI that cannot be started', async () => {
    const error = await failure(() => {
      throw Object.assign(new Error(`spawn claude ENOENT ${SECRET}`), { code: 'ENOENT' });
    });
    expect(error.message).toBe('could not start claude (ENOENT)');
  });

  it('a kind or model name that is not a plain word is not repeated', async () => {
    const error = await failure(variant({ is_error: true, subtype: `${SECRET} <b>` }));
    expect(error.message).toBe('claude reported an error (unknown)');
    const named = await failure(variant({ modelUsage: { [`${SECRET} x`]: {} } }));
    expect(named.message).toBe('answered by another model, not claude-haiku-5-5');
  });
});

describe('ClaudeCliTagModel inside the AI tagger', () => {
  it('a failed CLI call never throws past the tagger: the code tags are kept, with the reason', async () => {
    const { model: m, runner } = model({ ...ok(''), exitCode: 1 });
    const posting = {
      title: 'Staff Machine Learning Engineer, Radar',
      locationText: 'N/A',
      descriptionText: `You have 10+ years of experience with Python. ${SECRET}`,
    };
    const result = await new AiTagger(m).tag(posting);
    expect(result.fallback).toBe('model_error');
    expect(result.fallbackDetail).toBe('TagModelError: claude exited with status 1');
    expect(result.tags.role.value).not.toBe('not_stated');
    expect(JSON.stringify(result)).not.toContain(SECRET);
    // the posting did reach the CLI, on stdin, as the tagger's own prompt
    expect(runner.requests[0]!.stdin).toBe(readPrompt(posting).user);
  });
});
