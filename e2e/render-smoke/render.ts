import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { root, run, type Run } from '../smoke/stack.js';

/** What the Render smoke setup started, passed to the tests through the environment. */
export interface RenderStack {
  /** Prefix of every container and the network this run made. */
  name: string;
  network: string;
  image: string;
  /** The web service container as Render runs it: Caddy on PORT, the api behind it. */
  webUrl: string;
  /** The same container behind the stand-in for Render's front proxy. */
  frontUrl: string;
  /** Caddyfile.render behind the stand-in front proxy, in front of an echoing stand-in for the api. */
  echoUrl: string;
  /** The public origin the app is configured with (PUBLIC_BASE_URL). */
  publicOrigin: string;
}

export function renderStack(): RenderStack {
  const raw = process.env.RENDER_STACK;
  if (!raw) throw new Error('RENDER_STACK is not set; the render smoke global setup did not run');
  return JSON.parse(raw) as RenderStack;
}

export const PUBLIC_ORIGIN = 'https://jobfily.example';

/** The environment Render gives both services (render.yaml), with made-up secrets. */
export function appEnv(s: { name: string }): string[] {
  return Object.entries({
    NODE_ENV: 'production',
    DATABASE_URL: `postgres://jobfily:jobfily@${s.name}-db:5432/jobfily`,
    PUBLIC_BASE_URL: PUBLIC_ORIGIN,
    TRUST_PROXY_HOPS: '1',
    MAIL_SENDER: 'resend',
    // Never used: no test asks for a sign-in email.
    RESEND_API_KEY: 're_render_smoke_not_a_key',
    MAIL_FROM: 'Joblify <sign-in@jobfily.example>',
    CATALOG_AI_TAGGER: 'off',
    // Render sets PORT for every web service; 10000 is its default.
    PORT: '10000',
  }).flatMap(([k, v]) => ['-e', `${k}=${v}`]);
}

export function docker(args: string[], timeoutMs = 120_000, input?: string): Run {
  return run('docker', args, { timeoutMs, ...(input !== undefined ? { input } : {}) });
}

export function dockerOk(args: string[], timeoutMs?: number): string {
  const result = docker(args, timeoutMs);
  if (result.status !== 0)
    throw new Error(
      `docker ${args.join(' ')} exited ${result.status}\n${result.stdout}\n${result.stderr}`,
    );
  return result.stdout;
}

/** Starts a container of the render image on this run's network; returns its name. */
export function startWeb(s: RenderStack, suffix: string, extra: string[] = []): string {
  const name = `${s.name}-${suffix}`;
  dockerOk(['run', '-d', '--name', name, '--network', s.network, ...appEnv(s), ...extra, s.image]);
  return name;
}

/** A container's state: running, exited, ...; and its exit code. */
export function state(container: string): { status: string; exitCode: number } {
  const [status, code] = dockerOk([
    'inspect',
    '--format',
    '{{.State.Status}} {{.State.ExitCode}}',
    container,
  ])
    .trim()
    .split(' ');
  return { status: status!, exitCode: Number(code) };
}

export async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no port')),
      );
    });
  });
}

export const frontProxyScript = join(root, 'e2e/render-smoke/front-proxy.mjs');
export const echoScript = join(root, 'e2e/smoke/echo-upstream.mjs');

/** Removes every container and the network whose name starts with this run's prefix. */
export function removeAll(s: { name: string; network: string }): void {
  const ids = spawnSync('docker', ['ps', '-aq', '--filter', `name=^${s.name}-`], {
    encoding: 'utf8',
  }).stdout.trim();
  if (ids) docker(['rm', '-f', ...ids.split('\n')]);
  docker(['network', 'rm', s.network]);
}
