/**
 * Requests to the api. It sits behind the web server's /api proxy (vite.config.ts in development,
 * deploy/Caddyfile in production), on the app's own origin, so the session cookie is first-party.
 */
export const API = '/api';

export const JSON_HEADERS = { 'content-type': 'application/json' };

/**
 * What kind of failure an answer is, which decides what the page does:
 * - signed_out (401): the session ended; go to sign-in and come back.
 * - not_found (404), refused (400), rate_limited (429): the page explains in its own words.
 * - unavailable (5xx, or no answer at all): a plain message and a way to try again.
 * - failed: any other answer that is not a success.
 */
export type FailureKind =
  'signed_out' | 'not_found' | 'refused' | 'rate_limited' | 'unavailable' | 'failed';

export class ApiFailure extends Error {
  constructor(
    readonly kind: FailureKind,
    /** The HTTP status; 0 when the api could not be reached. */
    readonly status: number,
    /** The api's short error code (`{"error": "..."}`), when it gave one. */
    readonly code: string | null,
    /** A refusal's problem lines, each naming its field. Never shown as they are. */
    readonly problems: string[],
    /** How long to wait, from Retry-After. */
    readonly retryAfterSeconds: number | null,
  ) {
    super(`api answered ${status}`);
  }
}

function kindOf(status: number): FailureKind {
  if (status === 0 || status >= 500) return 'unavailable';
  if (status === 401) return 'signed_out';
  if (status === 404) return 'not_found';
  if (status === 429) return 'rate_limited';
  if (status === 400) return 'refused';
  return 'failed';
}

/** A failure from an answer's status, its body (parsed JSON, or anything else) and Retry-After. */
export function failureOf(status: number, body: unknown, retryAfter: string | null): ApiFailure {
  const fields = typeof body === 'object' && body !== null ? (body as Record<string, unknown>) : {};
  const code = typeof fields.error === 'string' ? fields.error : null;
  const problems = Array.isArray(fields.problems)
    ? fields.problems.filter((p): p is string => typeof p === 'string')
    : [];
  const seconds =
    retryAfter !== null && /^\d+$/.test(retryAfter.trim()) ? Number(retryAfter) : null;
  return new ApiFailure(kindOf(status), status, code, problems, seconds);
}

/**
 * Sends a request to the api and gives back a successful answer; anything else throws an
 * ApiFailure, an api that cannot be reached included.
 */
export async function request(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${API}${path}`, init);
  } catch {
    throw new ApiFailure('unavailable', 0, null, [], null);
  }
  if (res.ok) return res;
  const body: unknown = await res.json().catch(() => null);
  throw failureOf(res.status, body, res.headers.get('retry-after'));
}

/** A JSON request body with its header. */
export const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: JSON_HEADERS,
  body: JSON.stringify(body),
});

/** Whether a failure is this kind. */
export const isFailure = (error: unknown, kind: FailureKind): error is ApiFailure =>
  error instanceof ApiFailure && error.kind === kind;

/** The failure for "the api could not be asked". */
export const unreachable = (): ApiFailure => new ApiFailure('unavailable', 0, null, [], null);
