import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { type APIRequestContext, type APIResponse, expect, test } from '@playwright/test';
import { root, until } from '../smoke/stack.js';
import { docker, dockerOk, renderStack, startWeb, state } from './render.js';

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; " +
  "connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function expectSecurityHeaders(res: APIResponse): void {
  const all = res.headersArray().map((h) => ({ name: h.name.toLowerCase(), value: h.value }));
  for (const [name, value] of Object.entries({
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
    'content-security-policy': CSP,
  }))
    expect(
      all.filter((h) => h.name === name),
      `${res.url()} ${name}`,
    ).toEqual([{ name, value }]);
  expect(res.headers()['server'], `${res.url()} names no server`).toBeUndefined();
}

test.describe('the Render image: migrate before each deploy', () => {
  test('two pre-deploy migrate runs at once (web service and worker) both exit 0, and every migration is applied once', () => {
    const runs = JSON.parse(process.env.RENDER_MIGRATE_RUNS ?? '[]') as {
      status: number;
      output: string;
    }[];
    expect(runs.map((r) => r.status)).toEqual([0, 0]);
    for (const r of runs) expect(r.output).toContain('migrate up: done');

    const shipped = readdirSync(join(root, 'apps/api/src/database/migrations')).filter((f) =>
      f.endsWith('.up.sql'),
    ).length;
    const applied = dockerOk([
      'exec',
      `${renderStack().name}-db`,
      'psql',
      '-U',
      'jobfily',
      '-d',
      'jobfily',
      '-tAc',
      "select count(distinct name) || ' ' || count(*) from kysely_migration",
    ]);
    expect(applied.trim()).toBe(`${shipped} ${shipped}`);
  });
});

test.describe('the Render web service: Caddy on PORT in front of the api, one container', () => {
  test('the health check path, /api/health, reaches the api through Caddy, and the api its database', async ({
    request,
  }) => {
    const res = await request.get(`${renderStack().webUrl}/api/health`);
    expect(res.status()).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', database: 'up' });
    expectSecurityHeaders(res);
  });

  test('both OAuth well-known documents are served at the origin, every URL in them on the public origin', async ({
    request,
  }) => {
    const { webUrl, publicOrigin } = renderStack();
    const as = await request.get(`${webUrl}/.well-known/oauth-authorization-server`);
    expect(as.status()).toBe(200);
    const metadata = await as.json();
    expect(metadata.issuer).toBe(publicOrigin);
    for (const key of ['authorization_endpoint', 'token_endpoint', 'registration_endpoint'])
      expect(metadata[key], key).toMatch(new RegExp(`^${publicOrigin}/api/oauth/`));

    const pr = await request.get(`${webUrl}/.well-known/oauth-protected-resource/api/mcp`);
    expect(pr.status()).toBe(200);
    expect(await pr.json()).toMatchObject({
      resource: `${publicOrigin}/api/mcp`,
      authorization_servers: [publicOrigin],
    });
  });

  test('/api/mcp without a token is 401 with the bearer challenge that names the resource metadata', async ({
    request,
  }) => {
    const { webUrl, publicOrigin } = renderStack();
    const res = await request.post(`${webUrl}/api/mcp`, {
      data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
    });
    expect(res.status()).toBe(401);
    expect(res.headers()['www-authenticate']).toBe(
      `Bearer resource_metadata="${publicOrigin}/.well-known/oauth-protected-resource/api/mcp", scope="shortlist:read shortlist:write applications:read applications:write profile:read profile:write"`,
    );
    expectSecurityHeaders(res);
  });

  test('client routes are the app with index.html checked on every visit; hashed build files are kept for a year; a missing one is a 404', async ({
    request,
  }) => {
    const { webUrl } = renderStack();
    const index = await request.get(`${webUrl}/`);
    const html = await index.text();
    const asset = /src="(\/assets\/[^"]+\.js)"/.exec(html)![1]!;
    for (const route of [
      '/',
      '/sign-in/email',
      '/oauth/consent',
      '/privacy',
      '/some/client/route',
    ]) {
      const res = await request.get(`${webUrl}${route}`);
      expect(res.status(), route).toBe(200);
      expect(res.headers()['content-type'], route).toContain('text/html');
      expect(res.headers()['cache-control'], route).toBe('no-cache');
      expect(await res.text(), route).toBe(html);
      expectSecurityHeaders(res);
    }
    const js = await request.get(`${webUrl}${asset}`);
    expect(js.status()).toBe(200);
    expect(js.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
    expectSecurityHeaders(js);
    const missing = await request.get(`${webUrl}/assets/index-missing.js`);
    expect(missing.status()).toBe(404);
    expect(missing.headers()['cache-control']).toBeUndefined();
  });

  test('the deploy facts given at build time reach the pages: hosting, mail provider and the source code link', async ({
    page,
  }) => {
    const { webUrl } = renderStack();
    await page.goto(`${webUrl}/privacy`);
    const main = page.getByRole('main');
    await expect(main.getByRole('note', { name: 'Hosting' })).toContainText(
      'Render, Frankfurt (EU)',
    );
    await expect(main.getByRole('note', { name: 'Hosting' })).toContainText('Resend');
    await expect(
      page.getByRole('contentinfo').getByRole('link', { name: 'Source code' }),
    ).toHaveAttribute('href', 'https://code.jobfily.example/jobfily');
  });

  test('the api listens on the loopback only: another container on the network reaches Caddy, never the api', () => {
    const s = renderStack();
    const probe = (url: string) =>
      docker([
        'run',
        '--rm',
        '--network',
        s.network,
        '--entrypoint',
        'node',
        s.image,
        '-e',
        `fetch(${JSON.stringify(url)}).then((r) => console.log('status', r.status)).catch((e) => console.log('error', e.cause?.code))`,
      ]).stdout.trim();
    expect(probe(`http://${s.name}-web:10000/api/health`)).toBe('status 200');
    expect(probe(`http://${s.name}-web:3000/health`)).toBe('error ECONNREFUSED');
  });
});

test.describe('the Render image itself', () => {
  test("runs as the unprivileged node user, with what Render's SSH and shell need: ~/.ssh (0700) and an account that is not locked", () => {
    const s = renderStack();
    const said = dockerOk([
      'run',
      '--rm',
      '--entrypoint',
      'sh',
      s.image,
      '-c',
      'id -un; stat -c "%a %U" /home/node/.ssh',
    ]);
    expect(said.trim().split('\n')).toEqual(['node', '700 node']);
    const shadow = dockerOk([
      'run',
      '--rm',
      '--user',
      'root',
      '--entrypoint',
      'sh',
      s.image,
      '-c',
      'grep ^node: /etc/shadow | cut -d: -f2',
    ]);
    expect(shadow.trim()).toBe('*');
  });
});

test.describe('the Render worker: the same image, `jobfily worker`', () => {
  test('the worker starts from the render image and is live in the queue with its job loops', async () => {
    const worker = `${renderStack().name}-worker`;
    const said = await until(
      'the worker live',
      () => {
        const r = docker(['exec', worker, 'jobfily', 'worker-health']);
        return r.status === 0 ? r.stdout : undefined;
      },
      150_000,
    );
    expect(said.trim()).toMatch(/^worker live with \d+ job loops$/);
    expect(state(worker).status).toBe('running');
  });
});

/** Asks /api/oauth/authorize, which counts 20 requests a minute per client IP, as one visitor. */
async function authorize(
  request: APIRequestContext,
  visitor: string,
  spoof: string,
  noCf = false,
): Promise<number> {
  const res = await request.get(`${renderStack().frontUrl}/api/oauth/authorize?client_id=x`, {
    maxRedirects: 0,
    headers: {
      'x-test-visitor': visitor,
      'x-forwarded-for': spoof,
      'cf-connecting-ip': spoof,
      ...(noCf ? { 'x-test-no-cf': '1' } : {}),
    },
  });
  return res.status();
}

test.describe('the client IP behind Render-like proxies (front-proxy.mjs)', () => {
  test('what reaches the api: one address, the visitor from CF-Connecting-IP; a spoofed X-Forwarded-For or CF-Connecting-IP never wins', async ({
    request,
  }) => {
    const { echoUrl } = renderStack();
    const res = await request.get(`${echoUrl}/api/whoami`, {
      headers: {
        'x-test-visitor': '203.0.113.21',
        'x-forwarded-for': '198.51.100.7, 10.0.0.9',
        'cf-connecting-ip': '198.51.100.8',
      },
    });
    const seen = (await res.json()) as { xForwardedFor: string; xForwardedProto: string };
    expect(seen.xForwardedFor).toBe('203.0.113.21');
    expect(seen.xForwardedProto).toBe('https');
  });

  test('without CF-Connecting-IP the address is the nearest public hop in X-Forwarded-For: coarser, never the client claim', async ({
    request,
  }) => {
    const { echoUrl } = renderStack();
    const res = await request.get(`${echoUrl}/api/whoami`, {
      headers: {
        'x-test-visitor': '203.0.113.22',
        'x-test-no-cf': '1',
        'x-forwarded-for': '198.51.100.7',
      },
    });
    const seen = (await res.json()) as { xForwardedFor: string };
    expect(seen.xForwardedFor).toBe('198.51.100.200');
  });

  test('the real api counts the visitor: 20 authorize requests each with a new spoofed address, then 429; another visitor is not limited', async ({
    request,
  }) => {
    const statuses: number[] = [];
    for (let i = 0; i < 21; i++)
      statuses.push(await authorize(request, '203.0.113.31', `198.51.100.${i + 1}`));
    expect(statuses.slice(0, 20).every((s) => s !== 429)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect(await authorize(request, '203.0.113.32', '198.51.100.1')).not.toBe(429);
  });
});

test.describe('the start script: both processes or none', () => {
  /** Starts a fresh web service container and waits until Caddy and the api both answer. */
  async function freshWeb(suffix: string): Promise<string> {
    const c = startWeb(renderStack(), suffix);
    await until(
      `${c} answering`,
      () =>
        docker([
          'exec',
          c,
          'node',
          '-e',
          "fetch('http://127.0.0.1:10000/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))",
        ]).status === 0
          ? true
          : undefined,
      60_000,
    );
    return c;
  }

  /** Kills the process in the container whose command line starts with `prefix`. */
  function kill(container: string, prefix: string): void {
    dockerOk([
      'exec',
      container,
      'sh',
      '-c',
      `for d in /proc/[0-9]*; do if tr '\\0' ' ' < "$d/cmdline" 2>/dev/null | grep -q '^${prefix}'; then kill -KILL "\${d#/proc/}"; fi; done`,
    ]);
  }

  async function exited(container: string): Promise<number> {
    return until(
      `${container} exited`,
      () => {
        const st = state(container);
        return st.status === 'exited' ? st.exitCode : undefined;
      },
      20_000,
    );
  }

  test('when the api dies, the container exits with a failure, so Render restarts it', async () => {
    const c = await freshWeb('kill-api');
    kill(c, 'node dist/main.api.js');
    expect(await exited(c)).not.toBe(0);
    expect(docker(['logs', c]).stderr).toContain('api exited with status');
  });

  test('when Caddy dies, the container exits with a failure too', async () => {
    const c = await freshWeb('kill-caddy');
    kill(c, 'caddy run');
    expect(await exited(c)).not.toBe(0);
    expect(docker(['logs', c]).stderr).toContain('caddy exited with status');
  });

  test("Render's SIGTERM reaches both: the container stops within seconds, well inside the 30 s grace, the api ending on the signal", async () => {
    const c = await freshWeb('sigterm');
    const started = Date.now();
    dockerOk(['stop', '--time', '30', c], 60_000);
    expect(Date.now() - started).toBeLessThan(15_000);
    // 143 = 128 + SIGTERM: the api shut down on the signal; a SIGKILL after the grace would be 137.
    expect(state(c).exitCode).toBe(143);
    const logs = docker(['logs', c]);
    expect(logs.stdout + logs.stderr).toContain('stop signal, stopping caddy and the api');
    expect(logs.stdout + logs.stderr).toContain('"msg":"shutdown complete"');
  });
});
