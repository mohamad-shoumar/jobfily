import { AuthOptions, ConnectionsResponse, ErrorResponse, MeResponse } from '@jobfily/shared';

/** The api sits behind the web server's /api proxy (vite.config.ts), on the app's own origin. */
const API = '/api';

const JSON_HEADERS = { 'content-type': 'application/json' };

/** An answer from the api that is not a success, with its short error code. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(`api answered ${status} ${code}`);
  }
}

async function check(res: Response): Promise<Response> {
  if (res.ok) return res;
  const body = ErrorResponse.safeParse(await res.json().catch(() => null));
  throw new ApiError(res.status, body.success ? body.data.error : 'unknown');
}

export async function getAuthOptions(): Promise<AuthOptions> {
  return AuthOptions.parse(await (await check(await fetch(`${API}/auth/options`))).json());
}

/** The signed-in user, or null when signed out. */
export async function getMe(): Promise<MeResponse | null> {
  const res = await fetch(`${API}/me`);
  if (res.status === 401) return null;
  return MeResponse.parse(await (await check(res)).json());
}

export async function requestSignInLink(email: string): Promise<void> {
  await check(
    await fetch(`${API}/auth/email/start`, {
      method: 'POST',
      headers: JSON_HEADERS,
      body: JSON.stringify({ email }),
    }),
  );
}

export async function redeemSignInLink(token: string): Promise<MeResponse> {
  const res = await fetch(`${API}/auth/email/verify`, {
    method: 'POST',
    headers: JSON_HEADERS,
    body: JSON.stringify({ token }),
  });
  return MeResponse.parse(await (await check(res)).json());
}

export async function logOut(): Promise<void> {
  await check(await fetch(`${API}/auth/logout`, { method: 'POST' }));
}

/** Logs out every browser and disconnects every assistant. */
export async function logOutEverywhere(): Promise<void> {
  await check(await fetch(`${API}/auth/logout-everywhere`, { method: 'POST' }));
}

/** The assistants you connected over MCP, newest first. */
export async function getConnections(): Promise<ConnectionsResponse> {
  return ConnectionsResponse.parse(
    await (await check(await fetch(`${API}/me/connections`))).json(),
  );
}

/** Disconnects one assistant: its access stops at once. */
export async function disconnect(connectionId: string): Promise<void> {
  await check(
    await fetch(`${API}/me/connections/${encodeURIComponent(connectionId)}`, { method: 'DELETE' }),
  );
}

/** Where "Continue with Google" goes: a top-level navigation, so the api can redirect to Google. */
export const GOOGLE_START = `${API}/auth/google/start`;
