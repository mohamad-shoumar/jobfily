import { AuthOptions, ConnectionsResponse, MeResponse } from '@jobfily/shared';
import { API, isFailure, jsonBody, request } from '../http';

export async function getAuthOptions(): Promise<AuthOptions> {
  return AuthOptions.parse(await (await request('/auth/options')).json());
}

/** The signed-in user, or null when signed out. */
export async function getMe(): Promise<MeResponse | null> {
  try {
    return MeResponse.parse(await (await request('/me')).json());
  } catch (error) {
    if (isFailure(error, 'signed_out')) return null;
    throw error;
  }
}

export async function requestSignInLink(email: string): Promise<void> {
  await request('/auth/email/start', jsonBody('POST', { email }));
}

export async function redeemSignInLink(token: string): Promise<MeResponse> {
  return MeResponse.parse(
    await (await request('/auth/email/verify', jsonBody('POST', { token }))).json(),
  );
}

export async function logOut(): Promise<void> {
  await request('/auth/logout', { method: 'POST' });
}

/** Logs out every browser and disconnects every assistant and the extension. */
export async function logOutEverywhere(): Promise<void> {
  await request('/auth/logout-everywhere', { method: 'POST' });
}

/** Deletes the account and everything that is the user's (DELETE /me, data rule 1). */
export async function deleteAccount(): Promise<void> {
  await request('/me', { method: 'DELETE' });
}

/** The assistants you connected over MCP, and the extension, newest first. */
export async function getConnections(): Promise<ConnectionsResponse> {
  return ConnectionsResponse.parse(await (await request('/me/connections')).json());
}

/** Disconnects one of them: its access stops at once. */
export async function disconnect(connectionId: string): Promise<void> {
  await request(`/me/connections/${encodeURIComponent(connectionId)}`, { method: 'DELETE' });
}

/** Where "Continue with Google" goes: a top-level navigation, so the api can redirect to Google. */
export const GOOGLE_START = `${API}/auth/google/start`;
