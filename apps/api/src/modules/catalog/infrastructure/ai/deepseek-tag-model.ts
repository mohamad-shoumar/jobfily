import { z } from 'zod';
import type { ModelPrompt, ModelReply, TagModel } from '../../application/ports/tag-model.js';

/** The only host the model adapter calls. Kept apart from the job boards' BOARD_ORIGINS on purpose. */
export const DEEPSEEK_ORIGINS: readonly string[] = ['https://api.deepseek.com'];

/** The low-cost model the catalog tagger uses (non-thinking mode, see the request below). */
export const DEEPSEEK_MODEL = 'deepseek-flash';

export interface DeepSeekOptions {
  /** Read from the environment by the caller; it goes into the Authorization header and nowhere else. */
  apiKey: string;
  model: string;
  baseUrl: string;
  /** The origins `baseUrl` may have (scheme, host and port). */
  allowedOrigins: readonly string[];
  /** One call, request and whole answer, must finish in this time. */
  timeoutMs: number;
}

const DEFAULTS: Omit<DeepSeekOptions, 'apiKey'> = {
  model: DEEPSEEK_MODEL,
  baseUrl: 'https://api.deepseek.com',
  allowedOrigins: DEEPSEEK_ORIGINS,
  timeoutMs: 60_000,
};

/**
 * A failed model call. The message holds the host, path and status only: never the key, the
 * prompt, the posting or the provider's answer body, and it carries no `cause`.
 */
export class TagModelError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TagModelError';
  }
}

/** The part of the chat completions answer we read; everything else is ignored. */
const Completion = z.object({
  choices: z
    .array(
      z.object({
        message: z.object({ content: z.string().nullable() }),
        finish_reason: z.string().nullable(),
      }),
    )
    .min(1),
  usage: z.object({
    prompt_tokens: z.number().int().min(0),
    completion_tokens: z.number().int().min(0),
    prompt_cache_hit_tokens: z.number().int().min(0).optional(),
  }),
});

/**
 * TagModel on DeepSeek's chat completions API, with plain fetch: temperature 0, JSON output, thinking
 * off (it is on by default and would bill reasoning tokens), a timeout, no redirects (the request
 * carries the key), and only DEEPSEEK_ORIGINS.
 */
export class DeepSeekTagModel implements TagModel {
  readonly name: string;
  private readonly options: DeepSeekOptions;
  private readonly endpoint: URL;

  constructor(options: Partial<DeepSeekOptions> & { apiKey: string }) {
    this.options = { ...DEFAULTS, ...options };
    this.name = this.options.model;
    this.endpoint = new URL('/chat/completions', this.options.baseUrl);
    if (!this.options.allowedOrigins.includes(this.endpoint.origin)) {
      throw new TagModelError(`not an allowed model host: ${this.endpoint.origin}`);
    }
  }

  private where(): string {
    return `${this.endpoint.origin}${this.endpoint.pathname}`;
  }

  async complete(prompt: ModelPrompt): Promise<ModelReply> {
    const { apiKey, model, timeoutMs } = this.options;
    const signal = AbortSignal.timeout(timeoutMs);
    let text: string;
    try {
      const response = await fetch(this.endpoint, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${apiKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
          ],
          temperature: 0,
          max_tokens: prompt.maxOutputTokens,
          response_format: { type: 'json_object' },
          thinking: { type: 'disabled' },
          stream: false,
        }),
        redirect: 'manual',
        signal,
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new TagModelError(`HTTP ${response.status} from ${this.where()}`, response.status);
      }
      text = await response.text();
    } catch (error) {
      if (error instanceof TagModelError) throw error;
      if (signal.aborted)
        throw new TagModelError(`timed out after ${timeoutMs} ms: ${this.where()}`);
      const name = error instanceof Error ? error.name : 'Error';
      throw new TagModelError(`request failed (${name}): ${this.where()}`);
    }
    return this.reply(text);
  }

  private reply(text: string): ModelReply {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new TagModelError(`answer is not JSON: ${this.where()}`);
    }
    const parsed = Completion.safeParse(data);
    if (!parsed.success) throw new TagModelError(`answer has no completion: ${this.where()}`);
    const [choice] = parsed.data.choices;
    if (choice!.finish_reason !== 'stop') {
      throw new TagModelError(`reply did not finish (${String(choice!.finish_reason)})`);
    }
    const content = choice!.message.content ?? '';
    if (content.trim() === '') throw new TagModelError('reply is empty');
    const { usage } = parsed.data;
    return {
      content,
      usage: {
        inputTokens: usage.prompt_tokens,
        cachedInputTokens: usage.prompt_cache_hit_tokens ?? 0,
        outputTokens: usage.completion_tokens,
      },
    };
  }
}
