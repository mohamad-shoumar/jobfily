import {
  type HideJobRequestInput,
  HiddenJobsResponse,
  MyShortlistResponse,
  type SavedFilters,
  SavedFiltersResponse,
} from '@jobfily/shared';
import { isFailure, jsonBody, request } from '../http';

/** Your saved filters; null when you have saved none yet (then the app shows onboarding). */
export async function getSavedFilters(): Promise<SavedFiltersResponse | null> {
  try {
    return SavedFiltersResponse.parse(await (await request('/me/filters')).json());
  } catch (error) {
    if (isFailure(error, 'not_found')) return null;
    throw error;
  }
}

export async function saveFilters(filters: SavedFilters): Promise<SavedFiltersResponse> {
  return SavedFiltersResponse.parse(
    await (await request('/me/filters', jsonBody('PUT', filters))).json(),
  );
}

/** Your shortlist: your saved filters, never a job you hid. */
export async function getMyShortlist(cursor?: string): Promise<MyShortlistResponse> {
  const query = cursor ? `?cursor=${encodeURIComponent(cursor)}` : '';
  return MyShortlistResponse.parse(await (await request(`/me/shortlist${query}`)).json());
}

/** "Not for me": the job leaves your shortlist and does not come back. */
export async function hideJob(jobId: string, hide: HideJobRequestInput): Promise<void> {
  await request(`/me/jobs/${encodeURIComponent(jobId)}/hide`, jsonBody('POST', hide));
}

/** Shows a hidden job again: it is back on your shortlist when it fits your filters. */
export async function unhideJob(jobId: string): Promise<void> {
  await request(`/me/jobs/${encodeURIComponent(jobId)}/hide`, { method: 'DELETE' });
}

/** The jobs you marked "not for me", newest first. */
export async function getHiddenJobs(): Promise<HiddenJobsResponse['jobs']> {
  return HiddenJobsResponse.parse(await (await request('/me/jobs/hidden')).json()).jobs;
}
