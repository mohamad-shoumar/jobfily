import { mergeTags, type ModelTags, type TagSource } from '../../domain/tagger/merge-tags.js';
import type { TagField } from '../../domain/tagger/quote-check.js';
import {
  firstRead,
  fullReadAfterTitle,
  type TagPath,
  type TitleVerdict,
} from '../../domain/tagger/routing.js';
import { CODE_TAGGER_VERSION } from '../../domain/tagger/stored-tags.js';
import { tagPosting } from '../../domain/tagger/tag-posting.js';
import type { PostingTags, TaggerInput } from '../../domain/tagger/types.js';
import {
  type ModelPrompt,
  ModelUnavailableError,
  type ModelUsage,
  type TagModel,
} from '../ports/tag-model.js';
import { PROMPT_VERSION, readPrompt, titlePrompt } from './prompts.js';
import { parseReadReply, parseTitleReply } from './replies.js';

/** Why a posting kept the code tags for every field. */
export type Fallback = 'model_error' | 'invalid_reply';

/** One posting's tags and how they were made, stored with the tags so a posting can be re-tagged. */
export interface AiTagResult {
  tags: PostingTags;
  path: TagPath;
  /** Per field: the model's checked tag, the code tag, or not_stated (no model tag, and the code tag failed the check). */
  sources: Record<TagField | 'skills', TagSource>;
  /** Set when the model gave nothing usable and the code tags were kept for the whole posting. */
  fallback: Fallback | null;
  /** A short reason for the fallback: an error's name and message, never the prompt or a key. */
  fallbackDetail: string | null;
  /** The title check's answer, when the posting had one. */
  titleVerdict: TitleVerdict | null;
  /** "code-v2+<model>/prompt-<version>": which rules, model and prompts made these tags. */
  taggerVersion: string;
  /** Tokens per model call, title check first. */
  calls: { kind: 'title' | 'read'; usage: ModelUsage }[];
}

export interface AiTaggerOptions {
  /**
   * "routed" (production): the full read only for postings that may be developer jobs (routing.ts).
   * "full_read": every posting gets a full read, to measure the model on its own.
   */
  routing: 'routed' | 'full_read';
  /** false keeps no code tag as a fallback: a failed quote is not_stated ("ai-only" eval). */
  fallBackToCode: boolean;
}

/** A reading with nothing in it: merged with the code tags, it keeps each code tag that passes the quote check. */
const NO_MODEL_TAGS: ModelTags = {
  role: null,
  level: null,
  yearsMin: null,
  arrangement: null,
  countries: null,
  skills: null,
};

const MAX_DETAIL_CHARS = 200;

/** Never the error's cause or stack: only what our adapters put in the message. */
function detail(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
  return text.slice(0, MAX_DETAIL_CHARS);
}

export interface Failed {
  fallback: Fallback;
  detail: string;
}
type Asked<T> = { ok: true; value: T } | ({ ok: false } & Failed);

/**
 * The catalog's AI tagger (ADR 012): the code tagger first, then the model where routing says so,
 * each model tag kept only when its quote passes the quote check (mergeTags). A failed call, a timeout
 * or a reply that is not valid JSON keeps the code tags for that posting, with the reason recorded.
 * Only a model no call can reach (ModelUnavailableError) is thrown on.
 */
export class AiTagger {
  private readonly options: AiTaggerOptions;

  constructor(
    private readonly model: TagModel,
    options: Partial<AiTaggerOptions> = {},
  ) {
    this.options = { routing: 'routed', fallBackToCode: true, ...options };
  }

  get version(): string {
    return `${CODE_TAGGER_VERSION}+${this.model.name}/prompt-${PROMPT_VERSION}`;
  }

  async tag(input: TaggerInput): Promise<AiTagResult> {
    const code = tagPosting(input);
    const keepCode = (failed: Failed | null) =>
      this.codeOnly(input, code, path, calls, titleVerdict, failed);
    const calls: AiTagResult['calls'] = [];
    let path: TagPath = 'full_read';
    let titleVerdict: TitleVerdict | null = null;

    if (this.options.routing === 'routed' && firstRead(code) === 'title_check') {
      const title = await this.ask(titlePrompt(input.title), 'title', calls, parseTitleReply);
      path = 'title_check_only';
      if (!title.ok) return keepCode(title);
      titleVerdict = title.value;
      if (!fullReadAfterTitle(titleVerdict)) return keepCode(null);
      path = 'title_check_then_full_read';
    }

    const read = await this.ask(readPrompt(input), 'read', calls, parseReadReply);
    if (!read.ok) return keepCode(read);
    const merged = mergeTags(input, read.value, this.options.fallBackToCode ? code : null);
    return {
      tags: merged.tags,
      path,
      sources: merged.sources,
      fallback: null,
      fallbackDetail: null,
      titleVerdict,
      taggerVersion: this.version,
      calls,
    };
  }

  /**
   * The title check on its own (the eval runs it on every posting to measure the routing's safety
   * net). No verdict when the call failed or the reply was not one of the three answers; production
   * then keeps the code tags, so the eval counts that as keeping the job out.
   */
  async checkTitle(
    title: string,
  ): Promise<{ verdict: TitleVerdict | null; usage: ModelUsage[]; failure: Failed | null }> {
    const calls: AiTagResult['calls'] = [];
    const answer = await this.ask(titlePrompt(title), 'title', calls, parseTitleReply);
    const usage = calls.map((c) => c.usage);
    if (answer.ok) return { verdict: answer.value, usage, failure: null };
    return { verdict: null, usage, failure: { fallback: answer.fallback, detail: answer.detail } };
  }

  private async ask<T>(
    prompt: ModelPrompt,
    kind: 'title' | 'read',
    calls: AiTagResult['calls'],
    parse: (content: string) => T | null,
  ): Promise<Asked<T>> {
    let content: string;
    try {
      const reply = await this.model.complete(prompt);
      calls.push({ kind, usage: reply.usage });
      content = reply.content;
    } catch (error) {
      if (error instanceof ModelUnavailableError)
        throw calls.length > 0 ? new ModelUnavailableError(error.message, calls) : error;
      return { ok: false, fallback: 'model_error', detail: detail(error) };
    }
    const value = parse(content);
    if (value === null) {
      return { ok: false, fallback: 'invalid_reply', detail: `the ${kind} reply is not valid` };
    }
    return { ok: true, value };
  }

  /** The code tags, each still put through the quote check, when the model gave no reading (none at all without the code fallback). */
  private codeOnly(
    input: TaggerInput,
    code: PostingTags,
    path: TagPath,
    calls: AiTagResult['calls'],
    titleVerdict: TitleVerdict | null,
    failed: Failed | null,
  ): AiTagResult {
    const merged = mergeTags(input, NO_MODEL_TAGS, this.options.fallBackToCode ? code : null);
    return {
      tags: merged.tags,
      path,
      sources: merged.sources,
      fallback: failed?.fallback ?? null,
      fallbackDetail: failed?.detail ?? null,
      titleVerdict,
      taggerVersion: this.version,
      calls,
    };
  }
}
