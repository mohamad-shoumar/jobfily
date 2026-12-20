import { EXTENSION_REDIRECT_URI } from '@jobfily/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { JoblifyConnection, type Store } from './connection';

// The real authorization server answers in e2e/tests/extension/. Here it is a list of answers, so a
// test can say what the server does at a bad moment.
const ORIGIN = 'https://jobfily.example';

class MemoryStore implements Store {
  readonly kept = new Map<string, unknown>();
  async get(key: string) {
    return this.kept.has(key) ? { [key]: structuredClone(this.kept.get(key)) } : {};
  }
  async set(items: Record<string, unknown>) {
    for (const [key, value] of Object.entries(items)) this.kept.set(key, structuredClone(value));
  }
  async remove(key: string) {
    this.kept.delete(key);
  }
}

const tokens = (n: number) =>
  Response.json({ access_token: `jfa_${n}`, refresh_token: `jfr_${n}`, expires_in: 3600 });

describe("the extension's connection to an account", () => {
  let store: MemoryStore;
  let now: number;
  let sent: { path: string; body: string; init: RequestInit }[];
  let answers: (() => Response)[];
  let connection: JoblifyConnection;

  beforeEach(() => {
    store = new MemoryStore();
    now = Date.parse('2026-12-11T09:00:00Z');
    sent = [];
    answers = [];
    const server = async (url: unknown, init?: RequestInit) => {
      const path = String(url).replace(`${ORIGIN}/api/oauth/`, '');
      sent.push({ path, body: String(init?.body), init: init! });
      if (path === 'register') return Response.json({ client_id: 'jfm_1' }, { status: 201 });
      if (path === 'revoke') return new Response(null);
      return answers.shift()!();
    };
    connection = new JoblifyConnection(ORIGIN, store, server as typeof fetch, () => now);
  });

  const answerTo = (authorize: string, params: Record<string, string>) => {
    const state = new URL(authorize).searchParams.get('state')!;
    return `${EXTENSION_REDIRECT_URI}?${new URLSearchParams({ state, iss: ORIGIN, ...params })}`;
  };
  const connect = async () => {
    answers.push(() => tokens(1));
    return connection.finish(answerTo(await connection.begin(), { code: 'jfc_1' }));
  };

  it('asks with PKCE: the address carries the challenge, the code is traded with its verifier', async () => {
    const url = new URL(await connection.begin());
    answers.push(() => tokens(1));
    expect(await connection.finish(answerTo(url.toString(), { code: 'jfc_1' }))).toBe('connected');
    const traded = new URLSearchParams(sent.at(-1)!.body);
    const verifier = traded.get('code_verifier')!;
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
    expect(url.searchParams.get('code_challenge')).toBe(Buffer.from(digest).toString('base64url'));
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('scope')).toBe('autofill');
    expect(url.searchParams.get('resource')).toBe(`${ORIGIN}/api/autofill`);
    expect(url.toString()).not.toContain(verifier);
    expect(traded.get('code')).toBe('jfc_1');
    expect(await connection.accessToken()).toBe('jfa_1');
  });

  it('never sends the cookies of the web session', async () => {
    await connect();
    await connection.disconnect();
    expect(sent.map((s) => [s.path, s.init.credentials])).toEqual([
      ['register', 'omit'],
      ['token', 'omit'],
      ['revoke', 'omit'],
    ]);
  });

  it.each([
    ['another state', { state: 'someone-elses', code: 'jfc_9' }],
    ['another issuer', { iss: 'https://other.example', code: 'jfc_9' }],
  ])('ignores an answer with %s, and still takes the real one', async (_what, params) => {
    const url = await connection.begin();
    expect(await connection.finish(answerTo(url, params))).toBe('not_asked');
    expect(sent.map((s) => s.path)).toEqual(['register']);
    answers.push(() => tokens(1));
    expect(await connection.finish(answerTo(url, { code: 'jfc_1' }))).toBe('connected');
  });

  it('ignores an answer it never asked for, one used already, and one after 10 minutes', async () => {
    expect(await connection.finish(`${EXTENSION_REDIRECT_URI}?code=jfc_9&state=x`)).toBe(
      'not_asked',
    );
    const url = await connection.begin();
    answers.push(() => tokens(1));
    await connection.finish(answerTo(url, { code: 'jfc_1' }));
    expect(await connection.finish(answerTo(url, { code: 'jfc_1' }))).toBe('not_asked');
    const late = await connection.begin();
    now += 10 * 60 * 1000 + 1;
    expect(await connection.finish(answerTo(late, { code: 'jfc_2' }))).toBe('not_asked');
  });

  it('says when the user refused, and stays unconnected', async () => {
    const url = await connection.begin();
    expect(await connection.finish(answerTo(url, { error: 'access_denied' }))).toBe('denied');
    expect(await connection.accessToken()).toBeNull();
  });

  it('refreshes once when several callers need a token at the same time: a refresh token works once', async () => {
    await connect();
    now += 3600 * 1000;
    answers.push(() => tokens(2));
    expect(
      await Promise.all([
        connection.accessToken(),
        connection.accessToken(),
        connection.accessToken(),
      ]),
    ).toEqual(['jfa_2', 'jfa_2', 'jfa_2']);
    const refreshes = sent.filter((s) => s.body.includes('grant_type=refresh_token'));
    expect(refreshes.map((s) => new URLSearchParams(s.body).get('refresh_token'))).toEqual([
      'jfr_1',
    ]);
  });

  it('keeps the connection when Joblify is down, and forgets it when Joblify ended it', async () => {
    await connect();
    now += 3600 * 1000;
    answers.push(() => new Response('bad gateway', { status: 502 }));
    await expect(connection.accessToken()).rejects.toThrow(/502/);
    answers.push(() => Response.json({ error: 'invalid_grant' }, { status: 400 }));
    expect(await connection.accessToken()).toBeNull();
    expect(store.kept.size).toBe(0);
  });

  it('a token Joblify refused is replaced though its hour is not over, once for all who were refused', async () => {
    await connect();
    answers.push(() => tokens(2));
    expect(
      await Promise.all([connection.accessToken('jfa_1'), connection.accessToken('jfa_1')]),
    ).toEqual(['jfa_2', 'jfa_2']);
  });

  it('a connection ended at Joblify is forgotten as soon as its token is refused', async () => {
    await connect();
    answers.push(() => Response.json({ error: 'invalid_grant' }, { status: 400 }));
    expect(await connection.accessToken('jfa_1')).toBeNull();
    expect(store.kept.size).toBe(0);
  });

  it('connecting again ends the connection it replaces', async () => {
    await connect();
    answers.push(() => tokens(2));
    await connection.finish(answerTo(await connection.begin(), { code: 'jfc_2' }));
    expect(await connection.accessToken()).toBe('jfa_2');
    expect(sent.at(-1)).toMatchObject({ path: 'revoke' });
    expect(new URLSearchParams(sent.at(-1)!.body).get('token')).toBe('jfr_1');
  });
});
