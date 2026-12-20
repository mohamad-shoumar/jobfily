import {
  type ModelUsage,
  ModelUnavailableError,
  type TagModel,
} from '../../../catalog/application/ports/tag-model.js';
import type { SeenQuestion } from '../../domain/question-inventory.js';
import { categorizePrompt, categorizerVersion } from './prompt.js';
import { type Categorised, readReply } from './replies.js';

export interface BatchResult {
  /** One per question, in order; null when the call failed or its reply did not read. */
  results: Categorised[] | null;
  /** Why there are no results: a short reason, never the reply. */
  failure: string | null;
  /** The call's cost; null when no call was answered. */
  usage: ModelUsage | null;
}

/**
 * Puts a batch of form questions in categories with one model call (the TagModel port: the Claude
 * Code CLI, or recorded replies in tests and evals). A failed call or a reply that does not read
 * leaves the whole batch uncategorised, so a later run asks again; a ModelUnavailableError is passed
 * on, since every other batch would fail the same way.
 */
export class QuestionCategorizer {
  readonly version: string;

  constructor(private readonly model: TagModel) {
    this.version = categorizerVersion(model.name);
  }

  async categorize(batch: readonly SeenQuestion[]): Promise<BatchResult> {
    if (batch.length === 0) return { results: [], failure: null, usage: null };
    let reply;
    try {
      reply = await this.model.complete(categorizePrompt(batch));
    } catch (error) {
      if (error instanceof ModelUnavailableError) throw error;
      const { name, message } = error as Error;
      return { results: null, failure: `${name}: ${message}`, usage: null };
    }
    const results = readReply(reply.content, batch.length);
    return {
      results,
      failure: results === null ? 'invalid_reply' : null,
      usage: reply.usage,
    };
  }
}
