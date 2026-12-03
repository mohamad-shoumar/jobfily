import { describe, expect, it } from 'vitest';
import { leadPosting, modelRead } from './lead-posting.js';

const at = (iso: string) => new Date(iso);
const code = { aiPath: null, aiFallback: null } as const;
const read = { aiPath: 'full_read', aiFallback: null } as const;

describe('modelRead: whether the model tags are the ones in use', () => {
  it('a full read, or a title check that settled it, with no fallback is a model read', () => {
    expect(modelRead(read)).toBe(true);
    expect(modelRead({ aiPath: 'title_check_only', aiFallback: null })).toBe(true);
    expect(modelRead({ aiPath: 'title_check_then_full_read', aiFallback: null })).toBe(true);
  });

  it('code tags alone are not a model read', () => {
    expect(modelRead(code)).toBe(false);
  });

  it.each(['model_error', 'invalid_reply', 'over_cap'] as const)(
    'a %s fallback keeps the code tags, so it is not a model read even with a model path',
    (aiFallback) => {
      expect(modelRead({ aiPath: 'full_read', aiFallback })).toBe(false);
      expect(modelRead({ aiPath: null, aiFallback })).toBe(false);
    },
  );
});

describe("leadPosting: which posting's tags a job with several postings shows", () => {
  it('no postings, no lead', () => {
    expect(leadPosting([])).toBeNull();
  });

  it('one posting leads', () => {
    const only = { postingId: '7', taggedAt: at('2026-12-01T02:00:00Z'), ...code };
    expect(leadPosting([only])).toBe(only);
  });

  it('a posting the model read beats a code-tagged one, even one tagged later', () => {
    const ai = { postingId: '2', taggedAt: at('2026-12-01T02:00:00Z'), ...read };
    const newerCode = { postingId: '1', taggedAt: at('2026-12-03T02:00:00Z'), ...code };
    expect(leadPosting([newerCode, ai])).toBe(ai);
    expect(leadPosting([ai, newerCode])).toBe(ai);
  });

  it('between two of the same kind, the one tagged last leads', () => {
    const older = { postingId: '1', taggedAt: at('2026-12-01T02:00:00Z'), ...read };
    const newer = { postingId: '2', taggedAt: at('2026-12-02T02:00:00Z'), ...read };
    expect(leadPosting([older, newer])).toBe(newer);
    expect(leadPosting([newer, older])).toBe(newer);
    const olderCode = { ...older, ...code };
    const newerCode = { ...newer, ...code };
    expect(leadPosting([newerCode, olderCode])).toBe(newerCode);
  });

  it('tagged at the same moment, the lowest posting id leads, compared as numbers', () => {
    const when = at('2026-12-01T02:00:00Z');
    const nine = { postingId: '9', taggedAt: when, ...code };
    const ten = { postingId: '10', taggedAt: when, ...code };
    const big = { postingId: '9007199254740993', taggedAt: when, ...code };
    expect(leadPosting([ten, nine])).toBe(nine);
    expect(leadPosting([nine, ten])).toBe(nine);
    expect(leadPosting([big, ten])).toBe(ten);
  });

  it('the order the postings come in never changes the lead', () => {
    const postings = [
      { postingId: '3', taggedAt: at('2026-12-02T02:00:00Z'), ...code },
      { postingId: '5', taggedAt: at('2026-11-30T02:00:00Z'), ...read },
      { postingId: '4', taggedAt: at('2026-11-30T02:00:00Z'), ...read },
      { postingId: '6', taggedAt: at('2026-11-29T02:00:00Z'), ...read },
    ];
    const lead = leadPosting(postings);
    expect(lead?.postingId).toBe('4');
    expect(leadPosting([...postings].reverse())).toBe(lead);
  });
});
