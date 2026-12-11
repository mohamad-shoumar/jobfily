import type { Application } from '@jobfily/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getApplications, moveApplication } from './api';

const card = (stage: Application['stage']): Application => ({
  jobId: '1',
  title: 'Backend Engineer',
  company: 'Example Labs',
  url: null,
  jobStatus: 'open',
  arrangement: null,
  countries: [],
  stage,
  closedReason: null,
  savedAt: '2026-12-10T08:00:00.000Z',
  appliedAt: null,
  appliedHow: null,
  stageChangedAt: '2026-12-10T08:00:00.000Z',
  autofill: null,
  keptAnswers: 0,
});
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

describe('the list of cards', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('read before a move that was made meanwhile is read again, so it never undoes the move', async () => {
    let giveFirst!: (r: Response) => void;
    let lists = 0;
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (init?.method === 'PATCH') return json(card('applied'));
      lists += 1;
      if (lists > 1) return json({ applications: [card('applied')] });
      return new Promise<Response>((resolve) => (giveFirst = resolve));
    });
    const list = getApplications();
    await vi.waitFor(() => expect(lists).toBe(1));
    const moved = moveApplication('1', { stage: 'applied' });
    giveFirst(json({ applications: [card('saved')] }));
    expect((await list).map((c) => c.stage)).toEqual(['applied']);
    expect((await moved).stage).toBe('applied');
  });
});
