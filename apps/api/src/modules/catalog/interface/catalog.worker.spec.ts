import { describe, expect, it } from 'vitest';
import type { AiTagOutcome } from '../application/ai-tag-posting.js';
import { AiTagLog } from './catalog.worker.js';

const deferred = (day: string, spentUsd = 0.0104): AiTagOutcome => ({
  outcome: 'deferred',
  until: new Date(`${day}T00:00:00.000Z`),
  day: { day: '2026-12-03', spentUsd, postings: 9, calls: 12 },
});

describe('AiTagLog: the AI tagger logs day totals worth seeing, not a line per posting', () => {
  it('the first deferral of a day says the cap was reached, with the spend, and when postings run again', () => {
    const log = new AiTagLog(0.01);
    expect(log.lines(deferred('2026-12-04'))).toEqual([
      'AI tagging: daily cap reached on 2026-12-03 ($0.0104 of $0.0100, 9 postings read); ' +
        'deferred postings run again from 2026-12-04T00:00:00.000Z',
    ]);
  });

  it('later deferrals that day are counted at 10, 100 and 1,000, not logged one by one', () => {
    const log = new AiTagLog(0.01);
    const lines = Array.from({ length: 120 }, () => log.lines(deferred('2026-12-04'))).flat();
    expect(lines.slice(1)).toEqual([
      'AI tagging: 10 postings deferred by the cap on 2026-12-03',
      'AI tagging: 100 postings deferred by the cap on 2026-12-03',
    ]);
  });

  it('a new day starts its own count', () => {
    const log = new AiTagLog(0.01);
    log.lines(deferred('2026-12-04'));
    const next: AiTagOutcome = {
      outcome: 'deferred',
      until: new Date('2026-12-05T00:00:00.000Z'),
      day: { day: '2026-12-04', spentUsd: 0.011, postings: 10, calls: 10 },
    };
    expect(log.lines(next)[0]).toMatch(/^AI tagging: daily cap reached on 2026-12-04/);
  });

  it('a failed model call is always logged with its reason; a posting tagged as planned, skipped or read before is not', () => {
    const log = new AiTagLog(1);
    const tagged = { outcome: 'tagged', written: true, verdictChanged: false } as const;
    expect(
      log.lines({
        ...tagged,
        fallback: 'model_error',
        fallbackDetail: 'TagModelError: claude timed out after 120000 ms',
        costUsd: 0.005,
        day: '2026-12-03',
      }),
    ).toEqual([
      'AI tagging: a model call failed (TagModelError: claude timed out after 120000 ms); ' +
        'the posting keeps its code tags',
    ]);
    expect(
      log.lines({
        ...tagged,
        fallback: null,
        fallbackDetail: null,
        costUsd: 0.001,
        day: '2026-12-03',
      }),
    ).toEqual([]);
    expect(log.lines({ outcome: 'stale', reason: 'changed' })).toEqual([]);
    expect(log.lines({ outcome: 'done_before' })).toEqual([]);
  });

  it('a model no call can reach is logged once, not for each waiting posting, until a read works again', () => {
    const log = new AiTagLog(1);
    const down = 'claude is not signed in: run `claude`, sign in with /login, and try again';
    const line = `AI tagging: ${down}; postings keep their code tags, and \`pnpm ai-backfill\` reads them later`;
    expect(log.unavailable(down)).toEqual([line]);
    expect(log.unavailable(down)).toEqual([]);
    log.lines({ outcome: 'stale', reason: 'changed' });
    expect(log.unavailable(down)).toEqual([]);
    log.lines({
      outcome: 'tagged',
      written: true,
      fallback: null,
      fallbackDetail: null,
      verdictChanged: false,
      costUsd: 0.001,
      day: '2026-12-03',
    });
    expect(log.unavailable(down)).toEqual([line]);
  });
});
