import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

// The site stats page through the whole app: who sees it, and what it shows. The api is played by
// `answers`; the real one is checked in the api's owner-stats-route.int.spec.ts.

let answers: Record<string, () => Response>;
let asked: string[];
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const notFound = () => json({ message: 'Cannot GET /owner/stats', error: 'Not Found' }, 404);

const perDay = Array.from({ length: 30 }, (_, i) => ({
  day: new Date(Date.UTC(2026, 10, 21 + i)).toISOString().slice(0, 10),
  count: i === 29 ? 4 : i === 0 ? 1 : 0,
}));
const STATS = {
  signUps: { total: 1234, last7Days: 9, last30Days: 21, perDay },
  welcomeFinished: 17,
  extensionsConnected: 6,
  assistantsConnected: {
    total: 8,
    byClient: [
      { client: 'Claude', count: 5 },
      { client: 'ChatGPT', count: 2 },
      { client: 'Other', count: 1 },
    ],
  },
  autofill: {
    total: 40,
    last7Days: 12,
    byState: { filled: 30, needs_check: 6, failed: 3, filling: 1 },
    fieldsFilled: 512,
  },
  applicationsByStage: {
    saved: 11,
    applied: 7,
    interviewing: 2,
    offer: 1,
    rejected: 3,
    closed: 4,
  },
  openJobs: 3456,
};

beforeEach(() => {
  asked = [];
  answers = {
    'GET /me': () => json({ email: 'owner@example.com', owner: true }),
    'GET /owner/stats': () => json(STATS),
    'GET /auth/options': () => json({ google: false }),
    'GET /me/connections': () => json({ connections: [] }),
    'GET /me/profile': () => json({}, 500),
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
    asked.push(key);
    const answer = answers[key];
    if (!answer) throw new Error(`the test gave no answer for ${key}`);
    return answer();
  });
  window.scrollTo = () => undefined;
  window.localStorage.clear();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const open = (path: string) => {
  window.history.replaceState(null, '', path);
  render(<App />);
};

describe('the site stats page (/stats)', () => {
  it('an owner sees the counts, each under its name', async () => {
    open('/stats');
    expect(await screen.findByRole('heading', { name: 'Site stats', level: 1 })).toBeVisible();
    const signUps = screen.getByRole('region', { name: 'Sign-ups' });
    expect(within(signUps).getByText('1,234')).toBeVisible();
    expect(within(signUps).getByText('Last 7 days').nextElementSibling).toHaveTextContent('9');
    expect(within(signUps).getByText('Last 30 days').nextElementSibling).toHaveTextContent('21');
    const connections = screen.getByRole('region', { name: 'Connections' });
    expect(within(connections).getByText('Claude').nextElementSibling).toHaveTextContent('5');
    expect(within(connections).getByText('ChatGPT').nextElementSibling).toHaveTextContent('2');
    expect(within(connections).getByText('Extensions').nextElementSibling).toHaveTextContent('6');
    const autofill = screen.getByRole('region', { name: 'Autofill' });
    expect(within(autofill).getByText('Needs a check').nextElementSibling).toHaveTextContent('6');
    expect(within(autofill).getByText('Fields filled').nextElementSibling).toHaveTextContent('512');
    const tracker = screen.getByRole('region', { name: 'Tracker' });
    expect(within(tracker).getByText('Interviewing').nextElementSibling).toHaveTextContent('2');
    expect(screen.getByText('Finished the welcome steps').nextElementSibling).toHaveTextContent(
      '17',
    );
    expect(screen.getByText('Open jobs').nextElementSibling).toHaveTextContent('3,456');
    expect(document.title).toBe('Site stats · Jobfily');
  });

  it('sign-ups per day: one bar a day for 30 days, and the same as a list with each day’s count', async () => {
    open('/stats');
    const chart = await screen.findByRole('img', { name: /Sign-ups per day/ });
    expect(chart.querySelectorAll('rect')).toHaveLength(30);
    const list = screen.getByRole('list', { name: 'Sign-ups per day' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(30);
    expect(within(list).getByText('2026-12-20').nextElementSibling).toHaveTextContent('4');
    // No inline style: the CSP forbids it; the bars are sized by SVG attributes.
    expect(document.querySelector('[style]')).toBeNull();
  });

  it('a signed-in user who is not an owner sees the page-not-found page, and the counts are never asked for', async () => {
    answers['GET /me'] = () => json({ email: 'sam@example.com' });
    open('/stats');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    await waitFor(() => expect(document.title).toBe('Page not found · Jobfily'));
    expect(asked).not.toContain('GET /owner/stats');
  });

  it('signed out, it is the page-not-found page too, not a sign-in that would say a page is there', async () => {
    answers['GET /me'] = () => json({ error: 'signed_out' }, 401);
    open('/stats');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
    expect(window.location.pathname).toBe('/stats');
    expect(document.title).toBe('Page not found · Jobfily');
    expect(asked).not.toContain('GET /owner/stats');
  });

  it('when the api no longer counts you as an owner (404), the page is not found either', async () => {
    answers['GET /owner/stats'] = notFound;
    open('/stats');
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeVisible();
  });

  it('a failure other than not found says so, with Try again', async () => {
    answers['GET /owner/stats'] = () => json({}, 503);
    open('/stats');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});

describe('the link to the site stats', () => {
  it('is on the account page for an owner', async () => {
    open('/account');
    expect(await screen.findByRole('link', { name: 'Site stats' })).toHaveAttribute(
      'href',
      '/stats',
    );
  });

  it('is nowhere for anyone else', async () => {
    answers['GET /me'] = () => json({ email: 'sam@example.com' });
    open('/account');
    await screen.findByText('Signed in as sam@example.com');
    expect(screen.queryByRole('link', { name: 'Site stats' })).toBeNull();
  });
});
