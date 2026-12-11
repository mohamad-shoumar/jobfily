import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import {
  type ModelPrompt,
  type ModelReply,
  ModelUnavailableError,
  type TagModel,
} from '../../application/ports/tag-model.js';
import { spawnProcess, type ProcessResult, type ProcessRunner } from './process-runner.js';
import { TagModelError } from './tag-model-error.js';

/**
 * The model the catalog tagger uses, as the CLI names it in its reply. The call asks for the "haiku"
 * alias; a reply from any other model is refused, so a moved alias shows up as failed calls (and a
 * new name for the recorded replies) instead of silently changing the tags.
 */
export const CLAUDE_TAG_MODEL = 'claude-haiku-5-5';

export interface ClaudeCliOptions {
  run: ProcessRunner;
  /** The CLI program, found on PATH. */
  command: string;
  /** The --model value. */
  modelAlias: string;
  /** The only model whose reply is accepted. */
  model: string;
  timeoutMs: number;
  maxOutputBytes: number;
  /** Where each call's empty working folder is made. */
  tempRoot: string;
  /** The environment the CLI gets, less OUR_SECRETS. */
  env: Record<string, string | undefined>;
}

/** Settings of ours the CLI has no use for. */
const OUR_SECRETS = new Set([
  'DATABASE_URL',
  'RENDER_API_KEY',
  'RENDER_API_KEY_FILE',
  'RESEND_API_KEY',
  'GOOGLE_CLIENT_SECRET',
]);

const DEFAULTS: ClaudeCliOptions = {
  run: spawnProcess,
  command: 'claude',
  modelAlias: 'haiku',
  model: CLAUDE_TAG_MODEL,
  timeoutMs: 120_000,
  maxOutputBytes: 1_000_000,
  tempRoot: tmpdir(),
  env: process.env,
};

/** The part of `claude -p --output-format json` we read; everything else is ignored. */
const Result = z.object({
  type: z.literal('result'),
  subtype: z.string(),
  is_error: z.boolean(),
  api_error_status: z.number().int().nullable().optional(),
  result: z.string().optional(),
  stop_reason: z.string().nullable().optional(),
  total_cost_usd: z.number().min(0),
  usage: z.object({
    input_tokens: z.number().int().min(0),
    cache_creation_input_tokens: z.number().int().min(0).default(0),
    cache_read_input_tokens: z.number().int().min(0).default(0),
    output_tokens: z.number().int().min(0),
  }),
  modelUsage: z.record(z.string(), z.unknown()).default({}),
});

/** Only a short plain word from the CLI's output is repeated in an error message. */
const word = (value: unknown, otherwise: string): string =>
  typeof value === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(value) ? value : otherwise;

const signedOut = (command: string) =>
  new ModelUnavailableError(
    `${command} is not signed in: run \`${command}\`, sign in with /login, and try again`,
  );
const notFound = (command: string) =>
  new ModelUnavailableError(
    `${command} was not found: install the Claude Code CLI and put it on PATH`,
  );

/** The shell's "command not found": a wrapper script on PATH with no CLI behind it. */
const EXIT_NOT_FOUND = 127;

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/**
 * TagModel on the Claude Code CLI (`claude -p`), Claude Haiku (ADR 012). Each call is a fresh process
 * with no tools, no MCP servers, no settings files (so no CLAUDE.md, hooks or plugins), no skills and
 * no saved session, started in a new empty folder that is removed afterwards. The fixed instructions
 * go in --system-prompt and the posting on stdin, never as an argument. The program is started from an
 * argument list with no shell, and stopped after a timeout or once its output passes a size cap.
 *
 * FORCE_PROMPT_CACHING_5M: the CLI writes each prompt to the provider's prompt cache, for an hour at
 * twice the input price unless told otherwise. The instructions are read again within seconds and the
 * posting never, so the 5-minute cache, at 1.25 times, loses nothing.
 */
export class ClaudeCliTagModel implements TagModel {
  readonly name: string;
  private readonly options: ClaudeCliOptions;

  constructor(options: Partial<ClaudeCliOptions> = {}) {
    this.options = { ...DEFAULTS, ...options };
    this.name = this.options.model;
  }

  private env(): Record<string, string | undefined> {
    const ours = Object.entries(this.options.env).filter(([name]) => !OUR_SECRETS.has(name));
    return { ...Object.fromEntries(ours), FORCE_PROMPT_CACHING_5M: '1' };
  }

  private args(prompt: ModelPrompt): string[] {
    return [
      '-p',
      '--model',
      this.options.modelAlias,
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
      prompt.system,
    ];
  }

  async complete(prompt: ModelPrompt): Promise<ModelReply> {
    const { command, run, timeoutMs, maxOutputBytes, tempRoot } = this.options;
    const cwd = await mkdtemp(join(tempRoot, 'jobfily-tagger-'));
    let result: ProcessResult;
    try {
      result = await run({
        command,
        args: this.args(prompt),
        cwd,
        env: this.env(),
        stdin: prompt.user,
        timeoutMs,
        maxOutputBytes,
      });
    } catch (error) {
      const code = (error as { code?: unknown } | null)?.code;
      if (code === 'ENOENT') throw notFound(command);
      throw new TagModelError(`could not start ${command} (${word(code, 'unknown')})`);
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
    return this.reply(result);
  }

  private reply(result: ProcessResult): ModelReply {
    const { command, timeoutMs, maxOutputBytes, model } = this.options;
    if (result.timedOut) throw new TagModelError(`${command} timed out after ${timeoutMs} ms`);
    if (result.tooLarge) {
      throw new TagModelError(`${command} output over ${maxOutputBytes} bytes`);
    }
    const data = parseJson(result.stdout);
    if (result.exitCode !== 0) {
      if (result.exitCode === null) {
        throw new TagModelError(`${command} was stopped by ${word(result.signal, 'a signal')}`);
      }
      if (result.exitCode === EXIT_NOT_FOUND) throw notFound(command);
      const { subtype, api_error, api_error_status } = (data ?? {}) as Record<string, unknown>;
      if (api_error === 'no_credential' || api_error_status === 401) throw signedOut(command);
      if (api_error_status === 429) {
        throw new ModelUnavailableError(`${command}'s usage limit is reached: try again later`);
      }
      const why = [
        // The CLI also says "success" when the API refused the call.
        ...(subtype === undefined || subtype === 'success' ? [] : [word(subtype, 'unknown')]),
        ...(typeof api_error_status === 'number' ? [`API status ${api_error_status}`] : []),
      ].join(', ');
      throw new TagModelError(
        `${command} exited with status ${result.exitCode}${why === '' ? '' : ` (${why})`}`,
      );
    }
    if (data === undefined) throw new TagModelError(`${command} output is not JSON`);
    const parsed = Result.safeParse(data);
    if (!parsed.success) throw new TagModelError(`${command} output has no result`);
    const out = parsed.data;
    if (out.is_error || out.subtype !== 'success') {
      const status = out.api_error_status == null ? '' : `, API status ${out.api_error_status}`;
      throw new TagModelError(
        `${command} reported an error (${word(out.subtype, 'unknown')}${status})`,
      );
    }
    const models = Object.keys(out.modelUsage);
    if (models.length !== 1 || models[0] !== model) {
      const named =
        models.length === 0 ? 'no model' : models.map((m) => word(m, 'another model')).join(', ');
      throw new TagModelError(`answered by ${named}, not ${model}`);
    }
    if (out.stop_reason !== 'end_turn') {
      throw new TagModelError(`reply did not finish (${word(out.stop_reason, 'unknown')})`);
    }
    const content = out.result ?? '';
    if (content.trim() === '') throw new TagModelError('reply is empty');
    const { usage } = out;
    return {
      content,
      usage: {
        inputTokens:
          usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens,
        cachedInputTokens: usage.cache_read_input_tokens,
        outputTokens: usage.output_tokens,
        costUsd: out.total_cost_usd,
      },
    };
  }
}
