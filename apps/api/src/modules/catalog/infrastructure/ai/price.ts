import type { ModelUsage } from '../../application/ports/tag-model.js';

/** A model's price in US dollars per million tokens, as its provider lists it. */
export interface ModelPrice {
  model: string;
  /** Input tokens not in the prompt cache. */
  inputPerMillion: number;
  /** Input tokens served from the prompt cache. */
  cachedInputPerMillion: number;
  outputPerMillion: number;
  /** Where and when the numbers were read, for the eval report. */
  source: string;
}

/**
 * deepseek-flash at peak hours, read from https://api-docs.deepseek.com/quick_start/pricing on
 * 2026-12-03. Off-peak is half. Costs are reported at the peak price so they are never understated.
 */
export const DEEPSEEK_FLASH_PEAK: ModelPrice = {
  model: 'deepseek-flash',
  inputPerMillion: 0.3,
  cachedInputPerMillion: 0.006,
  outputPerMillion: 1.2,
  source: 'deepseek-flash peak price, api-docs.deepseek.com/quick_start/pricing, read 2026-12-03',
};

export function costUsd(usage: ModelUsage, price: ModelPrice): number {
  const uncached = usage.inputTokens - usage.cachedInputTokens;
  return (
    (uncached * price.inputPerMillion +
      usage.cachedInputTokens * price.cachedInputPerMillion +
      usage.outputTokens * price.outputPerMillion) /
    1_000_000
  );
}
