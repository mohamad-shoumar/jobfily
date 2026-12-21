import type { AutofillReport } from '@jobfily/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import { nextRun, type StoredRun } from '../domain/run.js';
import { type CardSaver, ReportRun, SaveFormAnswers } from './fill.js';
import type { RunStore } from './ports/runs.js';

const NOW = new Date('2026-12-11T09:00:00Z');
const SAM = 'sam';
const REPORT: AutofillReport = {
  state: 'filling',
  filled: 0,
  total: 0,
  needsYou: [],
  failure: null,
};

/** The tracker and the runs over one set of cards. */
class Memory implements RunStore, CardSaver {
  cards = new Set<string>();
  hidden = new Set<string>();
  jobs = new Set(['7', '8']);
  runs = new Map<string, StoredRun>();
  saves = 0;

  async execute(_userId: string, jobId: string) {
    this.saves += 1;
    if (!this.jobs.has(jobId)) return { kind: 'not_found' as const };
    if (this.hidden.has(jobId)) return { kind: 'hidden' as const };
    this.cards.add(jobId);
    return { kind: 'saved' as const };
  }
  async change(_userId: string, jobId: string, update: (run: StoredRun | null) => StoredRun) {
    if (!this.cards.has(jobId)) return null;
    const run = update(this.runs.get(jobId) ?? null);
    this.runs.set(jobId, run);
    return run;
  }
  async questions(_userId: string, jobId: string) {
    return this.runs.get(jobId)?.questions ?? [];
  }
}

describe('the fill of a form', () => {
  let memory: Memory;
  beforeEach(() => {
    memory = new Memory();
  });

  describe('reporting how it goes', () => {
    const report = (jobId: string, over: Partial<AutofillReport> = {}) =>
      new ReportRun(memory, memory, fixedClock(NOW)).execute(SAM, jobId, { ...REPORT, ...over });

    it('puts the job on the tracker when it is not there yet, once', async () => {
      const first = await report('7');
      expect(first).toEqual({ kind: 'done', value: nextRun(null, REPORT, NOW) });
      await report('7', { filled: 3, total: 4 });
      expect(memory.saves).toBe(1);
      expect(memory.runs.get('7')).toMatchObject({ filled: 3 });
    });

    it('a card the user removed does not come back with a later report of the same fill', async () => {
      await report('7');
      memory.cards.delete('7');
      memory.runs.delete('7');
      for (const later of [
        { total: 4 },
        { state: 'needs_check' },
        { state: 'filled', filled: 3, total: 4 },
        { state: 'failed', failure: 'tab_closed' },
      ] as const)
        expect(await report('7', later), JSON.stringify(later)).toEqual({ kind: 'not_found' });
      expect(memory.cards.size + memory.runs.size).toBe(0);
    });

    it('a hidden job is said to be hidden, and nothing is kept; a job that is none is not found', async () => {
      memory.hidden.add('8');
      expect(await report('8')).toEqual({ kind: 'hidden' });
      expect(await report('99')).toEqual({ kind: 'not_found' });
      expect(await report('7; drop')).toEqual({ kind: 'not_found' });
      expect(memory.runs.size).toBe(0);
    });
  });

  describe('keeping the answers the user agreed to save', () => {
    const kept: { owner: string; questions: string[]; company?: string | null }[] = [];
    const saved = (given: readonly { question: string; answer: string }[]) => ({
      saved: given.map((a) => ({ ...a, updatedAt: NOW })),
      refused: [],
    });
    const use = () =>
      new SaveFormAnswers(
        { company: async (jobId) => (memory.jobs.has(jobId) ? 'Example Labs' : null) },
        {
          execute: async (_user, given, source) => {
            const company = source?.company;
            kept.push({ owner: 'all', questions: given.map((a) => a.question), company });
            return saved(given);
          },
        },
        {
          execute: async (_user, jobId, given) => {
            if (!memory.cards.has(jobId)) return 'no_application' as const;
            kept.push({ owner: jobId, questions: given.map((a) => a.question) });
            return saved(given);
          },
        },
        memory,
        { execute: async () => [] },
      );
    const notice = { question: 'Notice period', answer: 'One month' };
    const why = { question: 'Why us?', answer: 'The product.' };
    beforeEach(() => {
      kept.length = 0;
    });

    it('each group goes where it was meant, with the company that answers for all jobs must not name', async () => {
      const result = await use().execute(SAM, '7', { forAllJobs: [notice], forThisJob: [why] });
      expect(result).toMatchObject({
        kind: 'done',
        value: { forAllJobs: { saved: [notice] }, forThisJob: { saved: [why] } },
      });
      expect(kept).toEqual([
        { owner: '7', questions: ['Why us?'] },
        { owner: 'all', questions: ['Notice period'], company: 'Example Labs' },
      ]);
    });

    it('answers for all jobs alone need no card, so a hidden job keeps none', async () => {
      memory.hidden.add('7');
      const result = await use().execute(SAM, '7', { forAllJobs: [notice], forThisJob: [] });
      expect(result.kind).toBe('done');
      expect(memory.saves).toBe(0);
    });

    it('a hidden job or one that is none keeps nothing at all, not even the answers for all jobs', async () => {
      memory.hidden.add('7');
      const both = { forAllJobs: [notice], forThisJob: [why] };
      expect(await use().execute(SAM, '7', both)).toEqual({ kind: 'hidden' });
      expect(await use().execute(SAM, '99', both)).toEqual({ kind: 'not_found' });
      expect(kept).toEqual([]);
    });
  });
});
