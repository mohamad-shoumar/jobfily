import { z } from 'zod';

/**
 * A Render Postgres database's allow list (the addresses that may connect from outside Render) and
 * its outside address, through Render's public API (api-docs.render.com).
 */
export interface RenderApi {
  /** https://api.render.com/v1, or a stand-in in tests. */
  url: string;
  key: string;
  sleep: (ms: number) => Promise<void>;
}

/**
 * The description of the entry this tool adds. Render keeps it with the entry, so whatever happens to
 * this process, the entry can be told apart from the others and taken out again, from any computer.
 */
export const TEMPORARY = 'jobfily tag-render, temporary';

/** Waits between tries, in ms: about a minute in all, the window of Render's rate limit. */
const RETRY_DELAYS = [1_000, 2_000, 4_000, 8_000, 16_000, 32_000];
/** Busy, limited or failing for now; any other error status is an answer. */
const passing = (status: number) => status === 409 || status === 429 || status >= 500;
const REQUEST_TIMEOUT_MS = 20_000;

const AllowList = z.array(z.object({ cidrBlock: z.string(), description: z.string() }));
type AllowList = z.infer<typeof AllowList>;
const Detail = z.object({ id: z.string(), name: z.string(), ipAllowList: AllowList });
const Listed = z.array(z.object({ postgres: z.object({ id: z.string(), name: z.string() }) }));
const ConnectionInfo = z.object({ externalConnectionString: z.url() });

/** One API call, tried again while Render is busy. Errors name the call and the status, nothing more. */
async function call<T extends z.ZodType>(
  api: RenderApi,
  method: 'GET' | 'PATCH',
  path: string,
  reply: T,
  body?: unknown,
): Promise<z.infer<T>> {
  for (let attempt = 0; ; attempt++) {
    let status: number | 'no connection' = 'no connection';
    try {
      const response = await fetch(`${api.url}${path}`, {
        method,
        headers: { authorization: `Bearer ${api.key}`, 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      status = response.status;
      if (response.ok) {
        const parsed = reply.safeParse(await response.json());
        if (parsed.success) return parsed.data;
        throw new Error(`Render answered ${method} ${path} in a shape this tool does not know`);
      }
    } catch (error) {
      if (typeof status === 'number' && status < 400) throw error;
    }
    if (status === 401) throw new Error('Render refused the API key (401)');
    if (typeof status === 'number' && !passing(status)) {
      throw new Error(`Render refused ${method} ${path} (${status})`);
    }
    const delay = RETRY_DELAYS[attempt];
    if (delay === undefined) throw new Error(`Render did not answer ${method} ${path} (${status})`);
    await api.sleep(delay);
  }
}

/** Another run has the database open, or left it open. Its entry is not ours to take out. */
export class AlreadyOpenError extends Error {}

export class RenderDatabase {
  private constructor(
    private readonly api: RenderApi,
    readonly id: string,
    readonly name: string,
  ) {}

  /** By its name in Render ("jobfily-db") or its ID ("dpg-..."). */
  static async find(api: RenderApi, nameOrId: string): Promise<RenderDatabase> {
    if (nameOrId.startsWith('dpg-')) {
      const found = await call(api, 'GET', `/postgres/${encodeURIComponent(nameOrId)}`, Detail);
      return new RenderDatabase(api, found.id, found.name);
    }
    const query = `?name=${encodeURIComponent(nameOrId)}&includeReplicas=false`;
    const found = await call(api, 'GET', `/postgres${query}`, Listed);
    if (found.length === 0) throw new Error(`this key sees no database named ${nameOrId}`);
    if (found.length > 1) {
      throw new Error(`this key sees ${found.length} databases named ${nameOrId}: use the ID`);
    }
    return new RenderDatabase(api, found[0]!.postgres.id, found[0]!.postgres.name);
  }

  async allowList(): Promise<AllowList> {
    return (await call(this.api, 'GET', `/postgres/${this.id}`, Detail)).ipAllowList;
  }

  /** Render replaces the whole list. */
  private async setAllowList(ipAllowList: AllowList): Promise<AllowList> {
    const path = `/postgres/${this.id}`;
    return (await call(this.api, 'PATCH', path, Detail, { ipAllowList })).ipAllowList;
  }

  /** Lets one IPv4 address connect, next to those already there. */
  async letIn(ip: string): Promise<void> {
    const before = await this.allowList();
    if (before.some((entry) => entry.description === TEMPORARY)) {
      throw new AlreadyOpenError(
        `${this.name} is already open: another tag-render is running, or one was killed before ` +
          'it could close it. If none is running: pnpm tag-render close',
      );
    }
    const cidrBlock = `${ip}/32`;
    if (before.some((entry) => entry.cidrBlock === cidrBlock)) return;
    const after = await this.setAllowList([...before, { cidrBlock, description: TEMPORARY }]);
    if (!after.some((entry) => entry.description === TEMPORARY)) {
      // Without the mark the entry could not be found again.
      await this.setAllowList(before);
      throw new Error('Render did not keep the description of the new entry');
    }
  }

  /**
   * Takes every temporary entry out and keeps the rest, also what was changed meanwhile. False when
   * there was none.
   */
  async shutOut(): Promise<boolean> {
    const before = await this.allowList();
    const rest = before.filter((entry) => entry.description !== TEMPORARY);
    if (rest.length === before.length) return false;
    const after = await this.setAllowList(rest);
    if (after.some((entry) => entry.description === TEMPORARY)) {
      throw new Error('Render kept the temporary entry');
    }
    return true;
  }

  /** The connection string from outside Render. Holds the password. */
  async url(): Promise<string> {
    const path = `/postgres/${this.id}/connection-info`;
    return externalUrl(
      (await call(this.api, 'GET', path, ConnectionInfo)).externalConnectionString,
    );
  }
}

/** Encrypted, with the server's certificate checked; a database on this computer stays as it is. */
export function externalUrl(url: string): string {
  const parsed = new URL(url);
  if (['localhost', '127.0.0.1'].includes(parsed.hostname)) return url;
  parsed.searchParams.set('sslmode', 'verify-full');
  return parsed.toString();
}

/** Takes the database's address, host and password out of a line of output. */
export function hideSecrets(databaseUrl: string): (line: string) => string {
  const { hostname, password } = new URL(databaseUrl);
  const secrets = [databaseUrl, password, decodeURIComponent(password), hostname].filter(
    (secret) => secret !== '',
  );
  return (line) => secrets.reduce((text, secret) => text.replaceAll(secret, '[database]'), line);
}
