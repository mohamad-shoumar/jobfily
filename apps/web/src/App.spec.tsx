import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

// Moving between pages, and who is signed in. The api is played by `answers`; the real one is in
// e2e/tests.

let answers: Record<string, () => Response>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const signedInAs = (email: string) => () => json({ email });

beforeEach(() => {
  answers = {
    'GET /me': signedInAs('sam@example.com'),
    'GET /auth/options': () => json({ google: false }),
    'GET /me/connections': () => json({ connections: [] }),
    'GET /me/profile': () => json({}, 500),
    'GET /me/jobs/hidden': () => json({ jobs: [] }),
  };
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${url.replace(/^\/api/, '')}`;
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

describe('another account signed in from another tab', () => {
  it('coming back to this tab shows that account, so nothing here acts on it under the old name', async () => {
    open('/account');
    expect(await screen.findByText('Signed in as sam@example.com')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete account' }));
    expect(screen.getByRole('button', { name: /for good/ })).toBeInTheDocument();

    answers['GET /me'] = signedInAs('alex@example.com');
    window.dispatchEvent(new Event('focus'));
    expect(await screen.findByText('Signed in as alex@example.com')).toBeInTheDocument();
    // The page starts over: a half-finished delete of the first account is not one of the second's.
    expect(screen.queryByRole('button', { name: /for good/ })).toBeNull();
  });

  it('switching back to the tab counts as coming back', async () => {
    open('/account');
    await screen.findByText('Signed in as sam@example.com');
    answers['GET /me'] = signedInAs('alex@example.com');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(await screen.findByText('Signed in as alex@example.com')).toBeInTheDocument();
  });

  it('coming back as the same account, or while the api is down, changes nothing', async () => {
    open('/account');
    await userEvent.click(await screen.findByRole('button', { name: 'Delete account' }));
    window.dispatchEvent(new Event('focus'));
    answers['GET /me'] = () => json({}, 502);
    window.dispatchEvent(new Event('focus'));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText('Signed in as sam@example.com')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /for good/ })).toBeInTheDocument();
  });
});

describe('moving between pages', () => {
  it('a link inside the page moves the keyboard to the new page, not back to the top of the site', async () => {
    open('/account');
    await userEvent.click(await screen.findByRole('link', { name: 'Jobs you hid' }));
    expect(await screen.findByRole('heading', { name: 'Jobs you hid' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveFocus();
  });

  it('a link to the page you are on adds nothing for Back to go through', async () => {
    open('/privacy');
    const before = window.history.length;
    await userEvent.click(screen.getByRole('link', { name: 'Privacy' }));
    await userEvent.click(screen.getByRole('link', { name: 'Privacy' }));
    expect(window.history.length).toBe(before);
  });

  it('an address with a slash at the end is the same page, to come back to after signing in too', async () => {
    answers['GET /me'] = () => json({ error: 'signed_out' }, 401);
    open('/hidden/');
    await waitFor(() => expect(window.location.pathname).toBe('/sign-in'));
    expect(await screen.findByText(/you will come back/)).toBeInTheDocument();
  });

  it('the header marks the page an address with a slash at the end shows', async () => {
    answers['GET /me'] = () => json({ error: 'signed_out' }, 401);
    open('/shortlist/');
    const header = screen.getByRole('banner');
    expect(within(header).getByRole('link', { name: 'Shortlist' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('the jobs you hid', () => {
  const hidden = (id: string, title: string) => ({
    id,
    title,
    company: 'Example Labs',
    hiddenAt: '2026-12-01T00:00:00.000Z',
  });

  it('each Show again names its job, and the keyboard goes on to the next one', async () => {
    answers['GET /me/jobs/hidden'] = () =>
      json({ jobs: [hidden('1', 'Job 1'), hidden('2', 'Job 2')] });
    answers['DELETE /me/jobs/1/hide'] = () => new Response(null, { status: 204 });
    open('/hidden');
    await userEvent.click(await screen.findByRole('button', { name: 'Show again: Job 1' }));
    expect(await screen.findByRole('status', { name: 'Shown again' })).toHaveTextContent('Job 1');
    expect(screen.getByRole('button', { name: 'Show again: Job 2' })).toHaveFocus();
  });

  it('one that fails after one that worked no longer says a job is back', async () => {
    answers['GET /me/jobs/hidden'] = () =>
      json({ jobs: [hidden('1', 'Job 1'), hidden('2', 'Job 2')] });
    answers['DELETE /me/jobs/1/hide'] = () => new Response(null, { status: 204 });
    answers['DELETE /me/jobs/2/hide'] = () => json({}, 500);
    open('/hidden');
    await screen.findByRole('list', { name: 'Hidden jobs' });
    const first = () => screen.getAllByRole('button', { name: /^Show again/ })[0]!;
    await userEvent.click(first());
    await screen.findByRole('status', { name: 'Shown again' });
    await userEvent.click(first());
    expect(await screen.findByRole('alert')).toHaveTextContent('not answering');
    expect(screen.queryByRole('status', { name: 'Shown again' })).toBeNull();
  });
});
