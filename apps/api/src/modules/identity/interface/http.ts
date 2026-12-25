/** The parts of an Express request and response the identity routes use. */
export interface HttpRequest {
  method: string;
  /** The path and query as asked, before any prefix was taken off (Express). */
  originalUrl?: string;
  url?: string;
  ip?: string;
  headers: Record<string, string | string[] | undefined>;
  query: Record<string, unknown>;
  body?: unknown;
  /** Set by SessionGuard. */
  user?: { userId: string; sessionId: string };
}

export interface HttpResponse {
  setHeader(name: string, value: string | string[]): void;
  getHeader(name: string): unknown;
  redirect(status: number, url: string): void;
}

/** Adds Set-Cookie values to a response, keeping any set before. */
export function addCookies(res: HttpResponse, ...cookies: string[]): void {
  const before = res.getHeader('Set-Cookie');
  const list = Array.isArray(before) ? before.map(String) : before ? [String(before)] : [];
  res.setHeader('Set-Cookie', [...list, ...cookies]);
}
