import { expect, it } from 'vitest';
import { JobfilyApi } from '../api';
import type { Browser } from './browser';
import { Fills } from './fills';
import type { SessionStore } from './keys';
import { newRun } from './run';
import { Runs } from './runs';

const NOW = Date.parse('2026-12-11T09:00:00Z');

it('a form’s page speaks for the run of its own tab only', async () => {
  const kept = new Map<string, unknown>();
  const store: SessionStore = {
    get: async (key) => (key === null ? Object.fromEntries(kept) : { [key]: kept.get(key) }),
    set: async (items) => Object.entries(items).forEach(([key, value]) => kept.set(key, value)),
    remove: async (keys) => keys.forEach((key) => kept.delete(key)),
  };
  const runs = new Runs(store);
  await runs.put('1', () => ({ ...newRun('mine', '1', NOW), tabId: 7 }));
  await runs.put('2', () => ({ ...newRun('other', '2', NOW), tabId: 8 }));
  const asked: string[] = [];
  const server = async (url: unknown) => {
    asked.push(String(url));
    return Response.json({});
  };
  const quiet = { alarm: async () => undefined } as Partial<Browser> as Browser;
  const api = new JobfilyApi(
    'https://jobfily.example',
    async () => 'jfa_1',
    server as typeof fetch,
  );
  const fills = new Fills(
    runs,
    api,
    quiet,
    () => '',
    () => NOW + 1000,
  );

  const progress = (run: string) => fills.message({ type: 'progress', run }, { tabId: 7 });
  const deadline = async (id: string) => (await runs.byId(id))!.deadline;
  const before = await deadline('other');
  await progress('other');
  expect(await deadline('other')).toBe(before);
  await progress('mine');
  expect(await deadline('mine')).toBeGreaterThan(before);

  const answer = { question: 'Why?', answer: 'Yes' };
  const save = { type: 'save', run: 'other', answer, forAllJobs: true } as const;
  expect(await fills.message(save, { tabId: 7 })).toBeNull();
  const undo = { ...answer, before: { forThisJob: null } };
  expect(await fills.message({ type: 'undo', run: 'other', undo }, { tabId: 7 })).toBeNull();
  expect(asked.filter((url) => url.includes('/jobs/2/'))).toEqual([]);
});

it('Jobfily is asked with the connection’s token, never with the user’s cookies', async () => {
  let sent: RequestInit | undefined;
  const server = async (_url: unknown, init?: RequestInit) => {
    sent = init;
    return new Response(null, { status: 204 });
  };
  const api = new JobfilyApi(
    'https://jobfily.example',
    async () => 'jfa_1',
    server as typeof fetch,
  );
  await api.applied('1');
  expect(new Headers(sent!.headers).get('authorization')).toBe('Bearer jfa_1');
  expect(new Request('https://jobfily.example', sent).credentials).toBe('omit');
});
