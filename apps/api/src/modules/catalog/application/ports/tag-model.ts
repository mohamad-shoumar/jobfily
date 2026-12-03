/** Tokens one model call used, as the provider billed them. */
export interface ModelUsage {
  /** Every input token, cached ones included. */
  inputTokens: number;
  /** The part of inputTokens served from the provider's prompt cache (billed lower). */
  cachedInputTokens: number;
  outputTokens: number;
  /**
   * What the provider says this call costs at its API list price, in US dollars, when it reports a
   * figure (the Claude Code CLI does). The eval's spend cap and cost per 1,000 postings use it.
   */
  costUsd?: number;
}

/** One request: fixed instructions first (so the provider can cache them), the posting last. */
export interface ModelPrompt {
  system: string;
  user: string;
  maxOutputTokens: number;
}

/** The model's raw text (a JSON object as a string, not yet trusted) and what it cost. */
export interface ModelReply {
  content: string;
  usage: ModelUsage;
}

/**
 * Port: a low-cost chat model that answers in JSON (ADR 012). Filled by Claude Haiku through the
 * Claude Code CLI (infrastructure/ai/claude-cli-tag-model.ts) and by recorded replies in evals and
 * tests; another provider fits behind the same port. It may throw (timeout, failed call, no recorded
 * reply); the AI tagger catches every throw and keeps the code tags for that posting.
 */
export interface TagModel {
  /** The model's name, recorded in the tagger version (e.g. "claude-haiku-5-5"). */
  readonly name: string;
  complete(prompt: ModelPrompt): Promise<ModelReply>;
}
