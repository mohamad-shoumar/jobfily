import {
  type HideJobRequestInput,
  MyShortlistResponse,
  type SavedFilters,
  SavedFiltersResponse,
} from '@jobfily/shared';

/** The api sits behind the web server's /api proxy (vite.config.ts), on the app's own origin. */
const API = '/api';
const JSON_HEADERS = { 'content-type': 'application/json' };

/** A refusal from the api: one line per problem, each naming its field. */
export class Refusal extends Error {
  constructor(readonly problems: string[]) {
    super(problems.join('; '));
  }
}

async function checked(res: Response): Promise<unknown> {
  const body: unknown = res.status === 204 ? null : await res.json().catch(() => null);
  if (res.status === 400) {
    const problems = (body as { problems?: unknown } | null)?.problems;
    throw new Refusal(Array.isArray(problems) ? problems.map(String) : ['bad request']);
  }
  if (!res.ok) throw new Error(`api answered ${res.status}`);
  return body;
}

/** Your saved filters; null when you have saved none yet (then the app shows onboarding). */
export async function getSavedFilters(): Promise<SavedFiltersResponse | null> {
  const res = await fetch(`${API}/me/filters`);
  if (res.status === 404) return null;
  return SavedFiltersResponse.parse(await checked(res));
}

export async function saveFilters(filters: SavedFilters): Promise<SavedFiltersResponse> {
  const res = await fetch(`${API}/me/filters`, {
    method: 'PUT',
    headers: JSON_HEADERS,
    body: JSON.stringify(filters),
  });
  return SavedFiltersResponse.parse(await checked(res));
}

/** Your shortlist: your saved filters, never a job you hid. */
export async function getMyShortlist(cursor?: string): Promise<MyShortlistResponse> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return MyShortlistResponse.parse(await checked(await fetch(`${API}/me/shortlist${query}`)));
}

/** "Not for me": the job leaves your shortlist and does not come back. */
export async function hideJob(jobId: string, hide: HideJobRequestInput): Promise<void> {
  await checked(
    await fetch(`${API}/me/jobs/${encodeURIComponent(jobId)}/hide`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify(hide),
    }),
  );
}

export async function unhideJob(jobId: string): Promise<void> {
  await checked(
    await fetch(`${API}/me/jobs/${encodeURIComponent(jobId)}/hide`, { method: 'DELETE' }),
  );
}
