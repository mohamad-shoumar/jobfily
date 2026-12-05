/** Identity's own HTTP client: only the sign-in provider's and the mail service's hosts, separate from the catalog's. */
export interface IdentityHttpClientOptions {
  /** The only origins asked (scheme, host and port). */
  allowedOrigins: readonly string[];
  /** One request, headers and body, must finish in this time. */
  timeoutMs: number;
  /** The most bytes read of one answer; a longer one is an error. */
  maxBodyBytes: number;
}

const DEFAULTS = { timeoutMs: 10_000, maxBodyBytes: 256 * 1024 };

/** The address without its query string, so nothing secret in a query reaches an error or a log. */
const address = (url: URL) => `${url.origin}${url.pathname}`;

/**
 * Asks only allow-listed origins, never follows a redirect (a token request must not be sent on to
 * another host), stops after a timeout and reads at most `maxBodyBytes`. Errors carry the address and
 * the status, never a request body (it holds the client secret) or an answer.
 */
export class IdentityHttpClient {
  private readonly options: IdentityHttpClientOptions;

  constructor(options: Partial<IdentityHttpClientOptions> & { allowedOrigins: readonly string[] }) {
    this.options = { ...DEFAULTS, ...options };
  }

  async getJson(url: string): Promise<{ body: unknown; cacheControl: string | null }> {
    return this.send(new URL(url), { method: 'GET' });
  }

  async postForm(url: string, form: Record<string, string>): Promise<unknown> {
    const { body } = await this.send(new URL(url), {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form).toString(),
    });
    return body;
  }

  /** Posts a JSON body; the answer's JSON. `headers` may carry a key; it is never put in an error. */
  async postJson(
    url: string,
    body: unknown,
    headers: Record<string, string> = {},
  ): Promise<unknown> {
    const answer = await this.send(new URL(url), {
      method: 'POST',
      headers: { ...headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    return answer.body;
  }

  private async send(
    target: URL,
    init: { method: string; headers?: Record<string, string>; body?: string },
  ): Promise<{ body: unknown; cacheControl: string | null }> {
    if (!this.options.allowedOrigins.includes(target.origin))
      throw new Error(`not an allowed host: ${target.origin}`);
    const signal = AbortSignal.timeout(this.options.timeoutMs);
    let response: Response;
    try {
      response = await fetch(target, {
        ...init,
        headers: { accept: 'application/json', ...init.headers },
        redirect: 'manual',
        signal,
      });
    } catch (error) {
      if (signal.aborted)
        throw new Error(`timed out after ${this.options.timeoutMs} ms: ${address(target)}`, {
          cause: error,
        });
      throw new Error(`request failed: ${address(target)}`, { cause: error });
    }
    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel();
      throw new Error(`refused a redirect from ${address(target)}`);
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`HTTP ${response.status} from ${address(target)}`);
    }
    const text = await this.read(response, target);
    try {
      return {
        body: JSON.parse(text) as unknown,
        cacheControl: response.headers.get('cache-control'),
      };
    } catch {
      throw new Error(`answer is not JSON: ${address(target)}`);
    }
  }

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
