import { createHash } from 'node:crypto';
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { z } from 'zod';
import type { ModelPrompt, ModelReply, TagModel } from '../../application/ports/tag-model.js';

/** No recorded reply for a prompt, and no live model to ask (or the spend cap is reached). */
export class MissingReplyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MissingReplyError';
  }
}

/** One recorded reply: a JSON line in a replies file. */
const Line = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/),
  content: z.string(),
  usage: z.object({
    inputTokens: z.number().int().min(0),
    cachedInputTokens: z.number().int().min(0),
    outputTokens: z.number().int().min(0),
    costUsd: z.number().min(0).optional(),
  }),
});

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

export interface RecordedTagModelOptions {
  /** The replies file (JSON lines). Missing is the same as empty. */
  file: string;
  /** The model the replies came from; part of every hash. */
  model: string;
  /** Asked on a miss and recorded (`--record`); without it a miss throws MissingReplyError. */
  live?: TagModel;
  /**
   * Live calls stop once the cost the live model reported for this run's calls reaches this many US
   * dollars. A live reply with no cost figure stops them too, since the cap could not be kept.
   */
  maxUsd?: number;
}

/**
 * Replays recorded real model replies, keyed by a hash of the model name and the exact prompt (its
 * text carries the prompt version and the posting). Evals and CI use it with no live model, so a
 * missing reply fails the run instead of calling a model. With `live`, a miss is asked for real and
 * appended to the file at once, so an interrupted recording keeps what it paid for.
 */
export class RecordedTagModel implements TagModel {
  readonly name: string;
  private readonly replies = new Map<string, ModelReply>();
  readonly stats = { served: 0, missing: 0, recorded: 0, spentUsd: 0 };
  private uncosted = false;

  constructor(private readonly options: RecordedTagModelOptions) {
    this.name = options.model;
    let text = '';
    try {
      text = readFileSync(options.file, 'utf8');
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
    for (const [i, raw] of text.split('\n').entries()) {
      if (raw.trim() === '') continue;
      const parsed = Line.safeParse(parseJson(raw));
      if (!parsed.success) throw new Error(`${options.file}:${i + 1} is not a recorded reply`);
      this.replies.set(parsed.data.hash, {
        content: parsed.data.content,
        usage: parsed.data.usage,
      });
    }
  }

  static hash(model: string, prompt: ModelPrompt): string {
    return createHash('sha256')
      .update(JSON.stringify([model, prompt.system, prompt.user, prompt.maxOutputTokens]))
      .digest('hex');
  }

  async complete(prompt: ModelPrompt): Promise<ModelReply> {
    const hash = RecordedTagModel.hash(this.name, prompt);
    const recorded = this.replies.get(hash);
    if (recorded !== undefined) {
      this.stats.served += 1;
      return recorded;
    }
    const { live, maxUsd = Infinity } = this.options;
    if (live === undefined) {
      this.stats.missing += 1;
      throw new MissingReplyError('no recorded reply for this prompt');
    }
    if (this.uncosted) {
      this.stats.missing += 1;
      throw new MissingReplyError(
        'the live model reported no cost, so the spend cap cannot be kept',
      );
    }
    if (this.stats.spentUsd >= maxUsd) {
      this.stats.missing += 1;
      throw new MissingReplyError(`spend cap of $${maxUsd} reached`);
    }
    const reply = await live.complete(prompt);
    if (reply.usage.costUsd === undefined) this.uncosted = true;
    else this.stats.spentUsd += reply.usage.costUsd;
    this.replies.set(hash, reply);
    mkdirSync(dirname(this.options.file), { recursive: true });
    appendFileSync(this.options.file, `${JSON.stringify({ hash, ...reply })}\n`);
    this.stats.recorded += 1;
    return reply;
  }
}
