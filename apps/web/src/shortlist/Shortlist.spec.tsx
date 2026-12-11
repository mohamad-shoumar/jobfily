import type {
  Application,
  MyShortlistJob,
  SavedFiltersResponse,
  ShortlistJob,
} from '@jobfily/shared';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AutofillProvider } from '../autofill/AutofillProvider';
import { type Session, SessionContext } from '../session';
import { MyShortlist, Shortlist } from './Shortlist';

// The lists' own rules about answers that come late, fail or run out. The api is played by `answer`;
// the same pages against the real api are in e2e/tests.

const job = (id: number, title = `Job ${id}`): ShortlistJob => ({
  id: String(id),
  title,
  company: 'Example Labs',
  url: `https://example.com/jobs/${id}`,
  role: 'backend',
  level: 'mid',
  yearsMin: null,
  arrangement: 'remote',
  countries: ['DE'],
  excerpt: 'We build reliable software.',
  listedAt: '2026-12-01T00:00:00.000Z',
  postedAt: null,
  reasons: [],
  matchedSkills: [],
  notStated: [],
});

const SAVED: SavedFiltersResponse = {
  roles: ['backend'],
  levels: [],
  countries: [],
  remote: false,
  arrangements: [],
  skills: [],
  postedWithinDays: null,
  updatedAt: '2026-12-01T00:00:00.000Z',
};

const page = (jobs: ShortlistJob[], nextCursor: string | null = null, roles = SAVED.roles) => ({
  jobs,
  nextCursor,
  postedWithinDays: 30,
  filters: { ...SAVED, roles, postedWithinDays: 30 },
  retiredSkills: [],
});

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });

/** An answer the test gives when it wants to. */
function later() {
  let give!: (r: Response) => void;
  const answer = new Promise<Response>((resolve) => (give = resolve));
  return { answer, give };
}

type Answer = (path: string, init?: RequestInit) => Response | Promise<Response> | undefined;
let answer: Answer;

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    const given = answer(url.replace(/^\/api/, ''), init);
    if (!given) throw new Error(`the test gave no answer for ${url}`);
    return given;
  });
  // No fade to wait for.
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const session = {
  me: { email: 'sam@example.com' },
  ended: vi.fn(),
} as unknown as Session;

function Mine() {
  const [saved, setSaved] = useState(SAVED);
  return (
    <SessionContext.Provider value={session}>
      <AutofillProvider me={{ email: 'sam@example.com' }}>
        <MyShortlist saved={saved} onSaved={setSaved} />
      </AutofillProvider>
    </SessionContext.Provider>
  );
}

const titles = () =>
  within(screen.getByRole('list', { name: 'Jobs' }))
    .queryAllByRole('article')
    .map((a) => a.getAttribute('aria-label'));
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const settled = () => new Promise((r) => setTimeout(r, 20));

describe('your shortlist: only the newest question is answered', () => {
  it('the first list, answering after you saved other filters, does not replace theirs', async () => {
    const first = later();
    let asked = 0;
    answer = (path) => {
      if (path === '/me/filters') return json({ ...SAVED, roles: ['mobile'] });
      if (path === '/me/shortlist')
        return asked++ === 0 ? first.answer : json(page([job(9, 'Mobile job')], null, ['mobile']));
    };
    render(<Mine />);
    await userEvent.click(button('Save filters'));
    await waitFor(() => expect(titles()).toEqual(['Mobile job']));
    first.give(json(page([job(1)], 'old')));
    await settled();
    expect(titles()).toEqual(['Mobile job']);
    expect(screen.getByLabelText('Your search')).toHaveTextContent('Mobile jobs');
    expect(screen.queryByRole('button', { name: 'More jobs' })).toBeNull();
  });

  it('More jobs, answering after you saved other filters, adds nothing to the new list', async () => {
    const more = later();
    let asked = 0;
    answer = (path) => {
      if (path === '/me/filters') return json(SAVED);
      if (path.startsWith('/me/shortlist?cursor=')) return more.answer;
      if (path === '/me/shortlist')
        return json(asked++ === 0 ? page([job(1)], 'old') : page([job(9)], 'new'));
    };
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'More jobs' }));
    await userEvent.click(button('Save filters'));
    await waitFor(() => expect(titles()).toEqual(['Job 9']));
    more.give(json(page([job(2)])));
    await settled();
    expect(titles()).toEqual(['Job 9']);
    // The new list still has its own next page.
    expect(button('More jobs')).toBeEnabled();
  });
});

describe('your shortlist: "Not for me" that does not work', () => {
  it('puts the job back with the reason on it, and the rest of the list stays as it was', async () => {
    answer = (path) =>
      path.endsWith('/hide') ? json({}, 500) : json(page([job(1), job(2)], 'next'));
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'Not for me: Job 1' }));
    await waitFor(() => expect(titles()).toEqual(['Job 1', 'Job 2']));
    const row = screen.getByRole('article', { name: 'Job 1' });
    expect(within(row).getByRole('alert')).toHaveTextContent('Jobfily is not answering right now');
    expect(screen.getByRole('status', { name: 'Shortlist results' })).toBeInTheDocument();
    expect(button('More jobs')).toBeEnabled();
  });

  it('never lists a page twice: an earlier page that failed and then loaded is not asked again', async () => {
    let failing = true;
    answer = (path) => {
      if (path.endsWith('/hide')) return json({}, 500);
      if (path.includes('cursor='))
        return failing ? json({}, 502) : json(page([job(3), job(4)], 'after'));
      return json(page([job(1), job(2)], 'next'));
    };
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'More jobs' }));
    failing = false;
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(titles()).toHaveLength(4));
    await userEvent.click(button('Not for me: Job 1'));
    await screen.findByRole('alert');
    for (const again of screen.queryAllByRole('button', { name: 'Try again' }))
      await userEvent.click(again);
    await settled();
    expect(titles()).toEqual(['Job 1', 'Job 2', 'Job 3', 'Job 4']);
  });

  it('a job that is no longer in the catalog stays off the list, with nothing to explain', async () => {
    answer = (path) =>
      path.endsWith('/hide') ? json({ error: 'not_found' }, 404) : json(page([job(1), job(2)]));
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'Not for me: Job 1' }));
    await settled();
    expect(titles()).toEqual(['Job 2']);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('from the drawer, the reason shows in the drawer, which moved on to the next job', async () => {
    answer = (path) => (path.endsWith('/hide') ? json({}, 500) : json(page([job(1), job(2)])));
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'Job 1' }));
    await userEvent.click(
      within(screen.getByRole('dialog', { name: 'Job 1' })).getByRole('button', {
        name: 'Not for me',
      }),
    );
    const drawer = await screen.findByRole('dialog', { name: 'Job 2' });
    expect(await within(drawer).findByRole('alert')).toHaveTextContent(
      /Job 1.*Jobfily is not answering right now/,
    );
  });
});

describe('your shortlist: taking a saved job back', () => {
  const saved = (keptAnswers: number): MyShortlistJob => ({
    ...job(1),
    stage: 'saved',
    keptAnswers,
  });
  const card = (keptAnswers: number): Application => ({
    jobId: '1',
    title: 'Job 1',
    company: 'Example Labs',
    url: 'https://example.com/jobs/1',
    jobStatus: 'open',
    arrangement: 'remote',
    countries: ['DE'],
    stage: 'saved',
    closedReason: null,
    savedAt: '2026-12-01T00:00:00.000Z',
    appliedAt: null,
    appliedHow: null,
    stageChangedAt: '2026-12-01T00:00:00.000Z',
    autofill: null,
    keptAnswers,
  });
  const QUESTION = 'Remove this job and the answers kept for it?';
  let removed: number;
  let kept: number;
  beforeEach(() => {
    removed = 0;
    kept = 2;
    answer = (path, init) => {
      if (path === '/me/applications') return json({ applications: [card(kept)] });
      if (init?.method === 'DELETE') {
        removed += 1;
        return new Response(null, { status: 204 });
      }
      if (init?.method === 'PUT') return json(card(0));
      return json(page([saved(kept)]));
    };
  });

  it('asks first when answers are kept for it, and Keep changes nothing', async () => {
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'Saved: Job 1' }));
    const dialog = screen.getByRole('dialog', { name: QUESTION });
    expect(dialog).toHaveTextContent('This cannot be undone.');
    expect(within(dialog).getByRole('button', { name: 'Keep' })).toHaveFocus();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Keep' }));
    expect(screen.queryByRole('dialog', { name: QUESTION })).toBeNull();
    expect(button('Saved: Job 1')).toBeVisible();
    expect(removed).toBe(0);

    await userEvent.click(button('Saved: Job 1'));
    await userEvent.click(button('Yes, remove'));
    expect(await screen.findByRole('button', { name: 'Save: Job 1' })).toBeVisible();
    await waitFor(() => expect(removed).toBe(1));

    // Saved anew it holds none, so the next click asks nothing.
    await userEvent.click(button('Save: Job 1'));
    await userEvent.click(button('Saved: Job 1'));
    await waitFor(() => expect(removed).toBe(2));
  });

  it('with no answers kept, one click is enough', async () => {
    kept = 0;
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'Saved: Job 1' }));
    await waitFor(() => expect(removed).toBe(1));
  });

  it('answers kept since the list was read count too, once the user comes back', async () => {
    kept = 0;
    render(<Mine />);
    await screen.findByRole('button', { name: 'Saved: Job 1' });
    await settled();
    kept = 1;
    window.dispatchEvent(new Event('focus'));
    await settled();
    await userEvent.click(button('Saved: Job 1'));
    expect(screen.getByRole('dialog', { name: QUESTION })).toBeVisible();
    expect(removed).toBe(0);
  });
});

describe('your shortlist: the end of what is shown', () => {
  it('every job shown set aside, with more to come: it offers them, and does not say none match', async () => {
    answer = (path) => {
      if (path.endsWith('/hide')) return new Response(null, { status: 204 });
      return json(path.includes('cursor=') ? page([job(2)]) : page([job(1)], 'next'));
    };
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'Not for me: Job 1' }));
    await waitFor(() => expect(titles()).toEqual([]));
    expect(screen.queryByRole('region', { name: 'No jobs match' })).toBeNull();
    await userEvent.click(button('More jobs'));
    await waitFor(() => expect(titles()).toEqual(['Job 2']));
  });
});

describe('the keyboard keeps its place', () => {
  it('More jobs moves it to the first new job', async () => {
    answer = (path) => json(path.includes('cursor=') ? page([job(2)]) : page([job(1)], 'next'));
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'More jobs' }));
    await waitFor(() => expect(button('Job 2')).toHaveFocus());
  });

  it('closing the drawer puts it on the job last shown, not the one first opened', async () => {
    answer = () => json(page([job(1), job(2), job(3)]));
    render(<Mine />);
    await userEvent.click(await screen.findByRole('button', { name: 'Job 1' }));
    await userEvent.click(button('Next job'));
    await userEvent.click(button('Next job'));
    const drawer = screen.getByRole('dialog', { name: 'Job 3' });
    // Next job is gone on the last job: the keyboard stays in the drawer.
    expect(within(drawer).queryByRole('button', { name: 'Next job' })).toBeNull();
    expect(drawer).toContainElement(document.activeElement as HTMLElement);
    await userEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    expect(button('Job 3')).toHaveFocus();
  });
});

describe('the filters drawer', () => {
  it('Cancel drops what you changed: the button counts the filters in use', async () => {
    answer = () => json(page([job(1)]));
    render(<Mine />);
    await screen.findByRole('article', { name: 'Job 1' });
    await userEvent.click(button('Filters, 1 set'));
    const drawer = screen.getByRole('dialog', { name: 'Filters' });
    await userEvent.click(within(drawer).getByRole('checkbox', { name: 'Hybrid' }));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Cancel' }));
    expect(button('Filters, 1 set')).toBeInTheDocument();
    await userEvent.click(button('Filters, 1 set'));
    expect(within(drawer).getByRole('checkbox', { name: 'Hybrid' })).not.toBeChecked();
  });
});

describe('the filters drawer, closed while a save is on its way', () => {
  it('keeps the filters being saved, so the count and the list agree once they are', async () => {
    const saving = later();
    answer = (path) => (path === '/me/filters' ? saving.answer : json(page([job(1)])));
    render(<Mine />);
    await userEvent.click(button('Filters, 1 set'));
    const drawer = screen.getByRole('dialog', { name: 'Filters' });
    await userEvent.click(within(drawer).getByRole('checkbox', { name: 'Hybrid' }));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Save filters' }));
    await userEvent.click(within(drawer).getByRole('button', { name: 'Cancel' }));
    saving.give(json({ ...SAVED, arrangements: ['hybrid'] }));
    await settled();
    expect(button('Filters, 2 set')).toBeInTheDocument();
  });
});

describe('the public shortlist', () => {
  it('More jobs, answering after another search, adds nothing to its list', async () => {
    const more = later();
    answer = (path) => {
      if (path.includes('cursor=')) return more.answer;
      return json(path.includes('security') ? page([job(9)]) : page([job(1)], 'next'));
    };
    render(<Shortlist />);
    await userEvent.click(screen.getByRole('checkbox', { name: 'Backend' }));
    await userEvent.click(button('Search'));
    await userEvent.click(await screen.findByRole('button', { name: 'More jobs' }));
    await userEvent.click(screen.getByRole('checkbox', { name: 'Security' }));
    await userEvent.click(button('Search'));
    await waitFor(() => expect(titles()).toEqual(['Job 9']));
    more.give(json(page([job(2)])));
    await settled();
    expect(titles()).toEqual(['Job 9']);
  });
});
