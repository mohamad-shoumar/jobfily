import { describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import type { TitleWordWeights } from './ports/shortlist-catalog.js';
import { RefreshTitleWordWeights } from './refresh-title-word-weights.js';

// The refresh itself is tested on real Postgres (kysely-title-word-weights.int.spec.ts).
describe('RefreshTitleWordWeights', () => {
  it("weighs the words as of the clock's now and reports what it wrote", async () => {
    const at: Date[] = [];
    const weights: TitleWordWeights = {
      weightsOf: async () => new Map(),
      refresh: async (when) => {
        at.push(when);
        return { written: 7, removed: 1 };
      },
    };
    const result = await new RefreshTitleWordWeights(
      weights,
      fixedClock('2026-12-03T06:00:00Z'),
    ).execute();
    expect(result).toEqual({ written: 7, removed: 1 });
    expect(at).toEqual([new Date('2026-12-03T06:00:00Z')]);
  });
});
