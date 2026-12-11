import {
  EXTENSION_REDIRECT_URI,
  type ExtensionFinished,
  ExtensionFinished as Finished,
} from '@jobfily/shared';
import { z } from 'zod';

/** The part of chrome.storage.local the connection uses. */
export interface Store {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
}

/**
 * What the extension may do with the account, as the consent page says it. Only the extension can get
 * this scope, and its token works only at `resource` (ADR 018).
 */
const SCOPE = 'autofill';
/** The consent page's request lives 10 minutes (ADR 014). */
const CONNECTING_MS = 10 * 60 * 1000;
/** An access token this close to its end is replaced first, so a request does not outlive it. */
const REFRESH_BEFORE_MS = 60 * 1000;

/** No answer for this long is a failure: the lock must not wait for ever. */
const ANSWER_WITHIN_MS = 15 * 1000;

const CONNECTION = 'connection';
const CONNECTING = 'connecting';

const Connection = z.object({
  clientId: z.string(),
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresAt: z.number(),
});
type Connection = z.infer<typeof Connection>;

const Connecting = z.object({
  clientId: z.string(),
  state: z.string(),
  verifier: z.string(),
  startedAt: z.number(),
});

const Registered = z.object({ client_id: z.string() });
const Tokens = z.object({
  access_token: z.string(),
  refresh_token: z.string(),
  expires_in: z.number(),
});
const Refused = z.object({ error: z.string() });

const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (text: string) =>
  base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));

/**
 * The extension's connection to the user's account: an OAuth public client with PKCE (ADR 014). The
 * consent page hands the answer back in a message (EXTENSION_REDIRECT_URI).
 *
 * Every step runs under one lock, shared by the service worker and the options page: a refresh token
 * works once, and using it twice ends the connection. Nothing is kept in memory, since Chrome stops
 * the worker whenever it is idle.
 */
export class JobfilyConnection {
  constructor(
    private readonly origin: string,
    private readonly store: Store,
    private readonly request: typeof fetch,
    private readonly now: () => number,
  ) {}

  /** Registers this browser as a client and gives the address to send the user to. */
  begin(): Promise<string> {
    return this.alone(async () => {
      // Registered anew each time: the server forgets a client once no connection uses it.
      const answer = await this.post(
        'register',
        JSON.stringify({
          client_name: 'Jobfily extension',
          redirect_uris: [EXTENSION_REDIRECT_URI],
        }),
        'application/json',
      );
      if (!answer.ok) throw new Error(`Jobfily refused to start connecting (${answer.status})`);
      const { client_id: clientId } = Registered.parse(await answer.json());
      const state = random();
      const verifier = random();
      await this.store.set({ [CONNECTING]: { clientId, state, verifier, startedAt: this.now() } });

      const url = new URL(`${this.origin}/api/oauth/authorize`);
      url.search = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: EXTENSION_REDIRECT_URI,
        code_challenge: await sha256(verifier),
        code_challenge_method: 'S256',
        scope: SCOPE,
        state,
        resource: `${this.origin}/api/autofill`,
      }).toString();
      return url.toString();
    });
  }

  /**
   * The user's answer, from the consent page. Only the answer to the request this extension made
   * counts: anyone can send the user to a consent page that answers here, but not with our state,
   * and their code would be for their own PKCE verifier.
   */
  finish(answer: string): Promise<ExtensionFinished['result']> {
    return this.alone(async () => {
      const { not_asked, denied, failed, connected } = Finished.shape.result.enum;
      const waiting = Connecting.safeParse((await this.store.get(CONNECTING))[CONNECTING]).data;
      if (!waiting || this.now() - waiting.startedAt > CONNECTING_MS) return not_asked;
      if (!answer.startsWith(`${EXTENSION_REDIRECT_URI}?`)) return not_asked;
      const params = new URL(answer).searchParams;
      if (params.get('state') !== waiting.state || params.get('iss') !== this.origin)
        return not_asked;

      await this.store.remove(CONNECTING);
      const code = params.get('code');
      if (code === null) return denied;
      const before = await this.current();
      const traded = await this.post(
        'token',
        new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          code_verifier: waiting.verifier,
          client_id: waiting.clientId,
          redirect_uri: EXTENSION_REDIRECT_URI,
        }),
      ).catch(() => null);
      if (!traded?.ok) return failed;
      await this.keep(waiting.clientId, traded);
      if (before) await this.revoke(before);
      return connected;
    });
  }

  /**
   * An access token good for at least a minute; null when not connected, or when Jobfily ended the
   * connection (the user disconnected it, or it was unused for 30 days). Throws when Jobfily cannot
   * be reached or is failing: the connection is kept, and the next call tries again.
   */
  accessToken(): Promise<string | null> {
    return this.alone(async () => {
      const connection = await this.current();
      if (!connection) return null;
      if (connection.expiresAt - this.now() > REFRESH_BEFORE_MS) return connection.accessToken;
      const answer = await this.post(
        'token',
        new URLSearchParams({
          grant_type: 'refresh_token',
          refresh_token: connection.refreshToken,
          client_id: connection.clientId,
        }),
      );
      if (answer.ok) return (await this.keep(connection.clientId, answer)).accessToken;
      const refused = Refused.safeParse(await answer.json().catch(() => null)).data;
      if (refused?.error !== 'invalid_grant')
        throw new Error(`Jobfily did not refresh the connection (${answer.status})`);
      await this.store.remove(CONNECTION);
      return null;
    });
  }

  /** Whether an account is connected, as far as this browser knows. Asks no one. */
  async connected(): Promise<boolean> {
    return (await this.current()) !== null;
  }

  /** Forgets the connection here and ends it at Jobfily, as far as Jobfily can be reached. */
  disconnect(): Promise<void> {
    return this.alone(async () => {
      const connection = await this.current();
      await this.store.remove(CONNECTION);
      if (connection) await this.revoke(connection);
    });
  }

  private async current(): Promise<Connection | null> {
    return Connection.safeParse((await this.store.get(CONNECTION))[CONNECTION]).data ?? null;
  }

  /** Stores the tokens before anything else: a rotated refresh token that is lost cannot be replaced. */
  private async keep(clientId: string, answer: Response): Promise<Connection> {
    const tokens = Tokens.parse(await answer.json());
    const connection: Connection = {
      clientId,
      accessToken: tokens.access_token,
      refreshToken: tokens.refresh_token,
      expiresAt: this.now() + tokens.expires_in * 1000,
    };
    await this.store.set({ [CONNECTION]: connection });
    return connection;
  }

  private async revoke(connection: Connection): Promise<void> {
    await this.post(
      'revoke',
      new URLSearchParams({ token: connection.refreshToken, client_id: connection.clientId }),
    ).catch(() => null);
  }

  /** Without cookies: Chrome would add the user's web session to a request to Jobfily. */
  private post(
    path: 'register' | 'token' | 'revoke',
    body: string | URLSearchParams,
    type = 'application/x-www-form-urlencoded',
  ): Promise<Response> {
    const request = this.request;
    return request(`${this.origin}/api/oauth/${path}`, {
      method: 'POST',
      headers: { 'content-type': type },
      body: body.toString(),
      credentials: 'omit',
      signal: AbortSignal.timeout(ANSWER_WITHIN_MS),
    });
  }

  private alone<T>(run: () => Promise<T>): Promise<T> {
    return navigator.locks.request('jobfily-connection', run) as Promise<T>;
  }
}
