import {
  type Place,
  PlaceSearchResponse,
  ProfileResponse,
  type ProfilePatchInput,
  ResumeInfo,
  type ResumeInfo as ResumeInfoType,
} from '@jobfily/shared';
import { jsonBody, request } from '../http';

/** Your profile: the field you work in, your answers for forms, and your CV's details. */
export async function getProfile(): Promise<ProfileResponse> {
  return ProfileResponse.parse(await (await request('/me/profile')).json());
}

/** Saves part of your profile; each answer group sent replaces the saved one. */
export async function patchProfile(patch: ProfilePatchInput): Promise<ProfileResponse> {
  return ProfileResponse.parse(
    await (await request('/me/profile', jsonBody('PATCH', patch))).json(),
  );
}

/** Uploads your CV, a PDF, replacing the one saved before. */
export async function uploadResume(file: File): Promise<ResumeInfoType> {
  const res = await request('/me/resume', {
    method: 'PUT',
    headers: { 'content-type': 'application/pdf', 'x-file-name': encodeURIComponent(file.name) },
    body: file,
  });
  return ResumeInfo.parse(await res.json());
}

export async function deleteResume(): Promise<void> {
  await request('/me/resume', { method: 'DELETE' });
}

/** Where your saved CV downloads from. */
export const RESUME_DOWNLOAD = '/api/me/resume';

/** Up to eight places whose name starts with the text typed, biggest first. */
export async function searchPlaces(
  q: string,
  country: string | null | undefined,
  signal?: AbortSignal,
): Promise<Place[]> {
  const query = new URLSearchParams({ q });
  if (country) query.set('country', country);
  const res = await request(`/places?${query.toString()}`, { signal });
  return PlaceSearchResponse.parse(await res.json()).places;
}
