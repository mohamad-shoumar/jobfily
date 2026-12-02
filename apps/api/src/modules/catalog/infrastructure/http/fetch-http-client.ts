import type { HttpClient } from '../../application/ports/board-source.js';
import { systemClock, type Clock } from '../../../../shared/clock.js';

export const DEFAULT_USER_AGENT = 'Jobfily/0.1 (+https://jobfily.com)';

/** The job board APIs the adapters ask (their `boardUrl`s); no other host is ever asked. */
export const BOARD_ORIGINS: readonly string[] = [
  'https://boards-api.greenhouse.io',
  'https://api.ashbyhq.com',
  'https://api.lever.co',
  'https://api.eu.lever.co',
  'https://apply.workable.com',
];

/** Redirects followed for one request, each to an allowed origin. */
const MAX_REDIRECTS = 3;

export interface FetchHttpClientOptions {
  /** Sent on every request, so a board can see who is asking and how to reach us. */
  userAgent: string;
  /** The least time between two requests to one host (polite pace). */
  minIntervalMs: number;
  /** A slower (or faster) pace for named hosts, keyed by URL host, e.g. "api.lever.co". */
  minIntervalMsByHost: Record<string, number>;
  /** One request, headers and body, must finish in this time. A timeout is not retried. */
  timeoutMs: number;
  /** Extra tries after the first, only on 429 and 5xx. */
  maxRetries: number;
  /** The wait before the first retry; it doubles for each retry after. */
  backoffMs: number;
  /**
   * The longest Retry-After waited for. A 429 or 5xx asking for a longer wait is not retried: its
   * error is the answer, and the board is asked again on another day's fetch.
   */
  maxRetryAfterMs: number;
  /** The only origins asked, a redirect's target included (scheme, host and port). */
  allowedOrigins: readonly string[];
  /** The most bytes read of one answer (after decompression); a longer one is an error. */
  maxBodyBytes: number;
  clock: Clock;
  sleep: (ms: number) => Promise<void>;
}

const DEFAULTS: FetchHttpClientOptions = {
  userAgent: DEFAULT_USER_AGENT,
  minIntervalMs: 1000,
  minIntervalMsByHost: {},
  timeoutMs: 30_000,
  maxRetries: 2,
  backoffMs: 2000,
  maxRetryAfterMs: 60_000,
  allowedOrigins: BOARD_ORIGINS,
  // The largest real board answer in the 2026-11-28 fetch is 38.8 MB (Greenhouse, anduril).
  maxBodyBytes: 200_000_000,
  clock: systemClock,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** The address without its query string, so a key in a query never reaches an error or a log. */
function address(url: URL): string {
  return `${url.origin}${url.pathname}`;
}

/** A non-2xx answer. `status` lets the fetch tell a board that is gone (404) from one that failed. */
export class HttpStatusError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    /** The Retry-After the answer gave, in ms from when it came; undefined when none was readable. */
    readonly retryAfterMs?: number,
  ) {
    super(`HTTP ${status} from ${url}`);
    this.name = 'HttpStatusError';
  }
}

function retryable(status: number): boolean {
  return status === 429 || status >= 500;
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

/** Retry-After as seconds ("120") or an HTTP date, in ms from `now`; undefined when unreadable. */
function retryAfterMs(header: string | null, now: Date): number | undefined {
  if (header === null) return undefined;
  const value = header.trim();
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? undefined : Math.max(0, at - now.getTime());
}

/** HttpClient on Node's fetch: paced per host, honest user agent, timeout, limited retries. */
export class FetchHttpClient implements HttpClient {
  private readonly options: FetchHttpClientOptions;
  /** For each host, the earliest time (ms) the next request may start. */
  private readonly nextSlot = new Map<string, number>();

  constructor(options: Partial<FetchHttpClientOptions> = {}) {
    this.options = { ...DEFAULTS, ...options };
  }

  /** The byte cap on one answer. */
  get maxBodyBytes(): number {
    return this.options.maxBodyBytes;
  }

  async getJson(url: string): Promise<unknown> {
    const target = new URL(url);
    if (!this.allowed(target)) throw new Error(`not an allowed board host: ${target.origin}`);
    let wait = 0;
    for (let attempt = 0; ; attempt++) {
      if (attempt > 0) await this.options.sleep(wait);
      await this.waitTurn(target.host);
      try {
        return await this.follow(target);
      } catch (error) {
        if (
          !(error instanceof HttpStatusError) ||
          !retryable(error.status) ||
          attempt >= this.options.maxRetries
        ) {
          throw error;
        }
        const backoff = this.options.backoffMs * 2 ** attempt;
        const asked = error.retryAfterMs ?? 0;
        if (asked > this.options.maxRetryAfterMs) throw error;
        wait = Math.max(backoff, asked);
      }
    }
  }

  private allowed(url: URL): boolean {
    return this.options.allowedOrigins.includes(url.origin);
  }

  /** One request, following up to MAX_REDIRECTS redirects, each to an allowed origin and paced. */
  private async follow(target: URL): Promise<unknown> {
    let url = target;
    for (let hop = 0; ; hop++) {
      const answer = await this.once(url);
      if (!(answer instanceof URL)) return answer;
      if (!this.allowed(answer)) {
        throw new Error(`redirected to a host that is not allowed: ${answer.origin}`);
      }
      if (hop >= MAX_REDIRECTS)
        throw new Error(`more than ${MAX_REDIRECTS} redirects: ${address(target)}`);
      url = answer;
      await this.waitTurn(url.host);
    }
  }

  /** Takes the host's next slot before waiting, so calls made at the same moment queue up. */
  private async waitTurn(host: string): Promise<void> {
    const interval = this.options.minIntervalMsByHost[host] ?? this.options.minIntervalMs;
    const now = this.options.clock.now().getTime();
    const slot = Math.max(now, this.nextSlot.get(host) ?? now);
    this.nextSlot.set(host, slot + interval);
    if (slot > now) await this.options.sleep(slot - now);
  }

  /** One request: the parsed JSON, or the URL a redirect points to (not followed here). */
  private async once(target: URL): Promise<unknown> {
    const { timeoutMs, userAgent } = this.options;
    const signal = AbortSignal.timeout(timeoutMs);
    let body: string;
    try {
      const response = await fetch(target, {
        headers: { 'user-agent': userAgent, accept: 'application/json' },
        redirect: 'manual',
        signal,
      });
      if (isRedirect(response.status)) {
        await response.body?.cancel();
        const location = response.headers.get('location');
        if (location === null) throw new HttpStatusError(response.status, address(target));
        return new URL(location, target);
      }
      if (!response.ok) {
        await response.body?.cancel();
        throw new HttpStatusError(
          response.status,
          address(target),
          retryAfterMs(response.headers.get('retry-after'), this.options.clock.now()),
        );
      }
      body = await this.read(response, target);
    } catch (error) {
      if (signal.aborted) {
        throw new Error(`timed out after ${timeoutMs} ms: ${address(target)}`, { cause: error });
      }
      throw error;
    }
    try {
      return JSON.parse(body) as unknown;
    } catch {
      throw new Error(`answer is not JSON: ${address(target)}`);
    }
  }

  /** The body as text, counting bytes as they arrive: past maxBodyBytes the read stops. */
  private async read(response: Response, target: URL): Promise<string> {
    const { maxBodyBytes } = this.options;
    const tooLarge = () =>
      new Error(`answer is larger than ${maxBodyBytes} bytes: ${address(target)}`);
    if (Number(response.headers.get('content-length')) > maxBodyBytes) {
      await response.body?.cancel();
      throw tooLarge();
    }
    if (response.body === null) return '';
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0;
    let text = '';
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        await reader.cancel();
        throw tooLarge();
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  }
}
