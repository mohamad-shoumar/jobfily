/** Tokens one model call used, as the provider billed them. */
export interface ModelUsage {
  /** Every input token, cached ones included. */
  inputTokens: number;
  /** The part of inputTokens served from the provider's prompt cache (billed lower). */
  cachedInputTokens: number;
  outputTokens: number;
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
 * Port: a low-cost chat model that answers in JSON (ADR 012). Filled by the DeepSeek adapter in
 * production and by recorded replies in evals and tests. It may throw (timeout, HTTP error, no
 * recorded reply); the AI tagger catches every throw and keeps the code tags for that posting.
 */
export interface TagModel {
  /** The model's name, recorded in the tagger version (e.g. "deepseek-flash"). */
  readonly name: string;
  complete(prompt: ModelPrompt): Promise<ModelReply>;
}
