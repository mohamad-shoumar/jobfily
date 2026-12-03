import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { BOARD_ORIGINS } from '../http/fetch-http-client.js';
import completion from './__fixtures__/deepseek-chat-completion-2026-12-03.json' with { type: 'json' };
import { DEEPSEEK_ORIGINS, DeepSeekTagModel, TagModelError } from './deepseek-tag-model.js';

// A real local HTTP server, not a fetch stub: the adapter's real fetch, headers, status handling and
// timeout are what is tested. The answer body is a recorded real DeepSeek chat completion
// (__fixtures__/deepseek-chat-completion-2026-12-03.json); variants change one field of it.

const FAKE = 'fake-deepseek-value-for-tests';
const PROMPT = {
  system: 'Answer in JSON: {"developer": "yes"|"no"|"unsure"}.',
  user: '<title>Senior Backend Engineer at the secret posting</title>',
  maxOutputTokens: 20,
};

interface Seen {
  method: string | undefined;
  url: string | undefined;
  headers: IncomingMessage['headers'];
  body: Record<string, unknown>;
}

type Handler = (res: ServerResponse, seen: Seen) => void;
const servers: Server[] = [];

async function serve(handler: Handler) {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk: Buffer) => (raw += chunk.toString()));
    req.on('end', () => {
      const entry = {
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: JSON.parse(raw),
      };
      seen.push(entry);
      handler(res, entry);
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const model = (timeoutMs = 5_000) =>
    new DeepSeekTagModel({ apiKey: FAKE, baseUrl: origin, allowedOrigins: [origin], timeoutMs });
  return { origin, seen, model };
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

const json =
  (status: number, body: unknown): Handler =>
  (res) => {
    res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };

/** Every error the adapter raised, for checks on its message. */
async function failure(promise: Promise<unknown>): Promise<TagModelError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(TagModelError);
    return error as TagModelError;
  }
  throw new Error('expected the call to fail');
}

/** No key, no prompt text, no posting text and no answer body in an error. */
function expectNothingSecret(error: Error) {
  for (const secret of [FAKE, PROMPT.system, PROMPT.user, 'secret posting', 'Invalid value']) {
    expect(error.message).not.toContain(secret);
    expect(String(error.stack)).not.toContain(FAKE);
  }
  expect(error.cause).toBeUndefined();
}

describe('DeepSeekTagModel: the request', () => {
  it('posts to /chat/completions with the key, temperature 0, JSON output and thinking off', async () => {
    const { seen, model } = await serve(json(200, completion));
    await model().complete(PROMPT);
    const [request] = seen;
    expect(request!.method).toBe('POST');
    expect(request!.url).toBe('/chat/completions');
    expect(request!.headers.authorization).toBe(`Bearer ${FAKE}`);
    expect(request!.body).toMatchObject({
      model: 'deepseek-flash',
      temperature: 0,
      max_tokens: 20,
      response_format: { type: 'json_object' },
      thinking: { type: 'disabled' },
      stream: false,
      messages: [
        { role: 'system', content: PROMPT.system },
        { role: 'user', content: PROMPT.user },
      ],
    });
  });

  it('returns the content and the billed tokens of a real answer', async () => {
    const { model } = await serve(json(200, completion));
    expect(await model().complete(PROMPT)).toEqual({
      content: '{"developer": "yes"}',
      usage: { inputTokens: 62, cachedInputTokens: 0, outputTokens: 6 },
    });
  });
});

describe('DeepSeekTagModel: only api.deepseek.com', () => {
  it('its allow-list is api.deepseek.com alone, apart from the job board hosts', () => {
    expect(DEEPSEEK_ORIGINS).toEqual(['https://api.deepseek.com']);
    expect(BOARD_ORIGINS).not.toContain('https://api.deepseek.com');
  });

  it('refuses any other host before a request is made', () => {
    for (const baseUrl of [
      'https://api.openai.com',
      'http://api.deepseek.com',
      BOARD_ORIGINS[0]!,
    ]) {
      expect(() => new DeepSeekTagModel({ apiKey: FAKE, baseUrl })).toThrow(
        /not an allowed model host/,
      );
    }
  });

  it('never follows a redirect (the request carries the key)', async () => {
    const elsewhere = await serve(json(200, completion));
    const { model } = await serve((res) => {
      res.writeHead(307, { location: `${elsewhere.origin}/chat/completions` });
      res.end();
    });
    const error = await failure(model().complete(PROMPT));
    expect(error.status).toBe(307);
    expect(elsewhere.seen).toHaveLength(0);
  });
});

describe('DeepSeekTagModel: failures carry the status and host, never the key, prompt or body', () => {
  it('an HTTP error', async () => {
    const { model } = await serve(json(401, { error: { message: 'Invalid value fake-deepseek' } }));
    const error = await failure(model().complete(PROMPT));
    expect(error.status).toBe(401);
    expect(error.message).toMatch(/^HTTP 401 from http:\/\/127\.0\.0\.1:\d+\/chat\/completions$/);
    expectNothingSecret(error);
  });

  it('a timeout', async () => {
    const { model } = await serve(() => {
      // never answers
    });
    const error = await failure(model(100).complete(PROMPT));
    expect(error.message).toMatch(/timed out after 100 ms/);
    expectNothingSecret(error);
  });

  it('a host that refuses the connection', async () => {
    const { origin, model } = await serve(json(200, completion));
    for (const server of servers.splice(0)) {
      await new Promise((resolve) => server.close(resolve));
    }
    const error = await failure(model().complete(PROMPT));
    expect(error.message).toContain(origin);
    expectNothingSecret(error);
  });

  it('an answer that is not JSON', async () => {
    const { model } = await serve((res) => {
      res.writeHead(200, { 'content-type': 'text/html' });
      res.end('<html>Invalid value fake-deepseek</html>');
    });
    expectNothingSecret(await failure(model().complete(PROMPT)));
  });

  it('an answer with no completion in it', async () => {
    const { model } = await serve(json(200, { ...completion, choices: [] }));
    expect((await failure(model().complete(PROMPT))).message).toMatch(/no completion/);
  });

  it('a reply cut off at the token limit is refused, not repaired', async () => {
    const cut = {
      ...completion,
      choices: [{ ...completion.choices[0], finish_reason: 'length' }],
    };
    const { model } = await serve(json(200, cut));
    expect((await failure(model().complete(PROMPT))).message).toMatch(/did not finish \(length\)/);
  });

  it('an empty reply is refused', async () => {
    const empty = {
      ...completion,
      choices: [{ ...completion.choices[0], message: { role: 'assistant', content: '  ' } }],
    };
    const { model } = await serve(json(200, empty));
    expect((await failure(model().complete(PROMPT))).message).toMatch(/empty/);
  });
});
