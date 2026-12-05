import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = join(dirname(fileURLToPath(import.meta.url)), '../..');
const deployDir = join(root, 'deploy');

/** What the global setup chose for this run, passed to the tests through the environment. */
export interface Stack {
  project: string;
  /** The app's origin through Caddy, e.g. https://localhost:41234 (PUBLIC_BASE_URL). */
  baseUrl: string;
  /** The second Caddy, in front of the echoing stand-in. */
  echoUrl: string;
  /** The images' tag. */
  tag: string;
  port: number;
  echoPort: number;
}

export function stack(): Stack {
  const raw = process.env.SMOKE_STACK;
  if (!raw) throw new Error('SMOKE_STACK is not set; the smoke global setup did not run');
  return JSON.parse(raw) as Stack;
}

/** The environment compose.yml and compose.smoke.yml read for ${...}. */
export function composeEnv(s: Stack): Record<string, string> {
  return {
    COMPOSE_PROJECT_NAME: s.project,
    JOBFILY_TAG: s.tag,
    // The app's settings come from the production example, overridden by compose.smoke.yml.
    JOBFILY_ENV_FILE: '.env.production.example',
    PUBLIC_BASE_URL: s.baseUrl,
    SMOKE_PORT: String(s.port),
    SMOKE_ECHO_PORT: String(s.echoPort),
  };
}

export interface Run {
  status: number | null;
  stdout: string;
  stderr: string;
}

export function run(
  command: string,
  args: string[],
  options: { env?: Record<string, string>; timeoutMs?: number; cwd?: string; input?: string } = {},
): Run {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? root,
    ...(options.input !== undefined ? { input: options.input } : {}),
    env: { ...process.env, ...options.env },
    encoding: 'utf8',
    timeout: options.timeoutMs ?? 120_000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

/** `docker compose` on this run's project, with both files; `input` is its standard input. */
export function compose(s: Stack, args: string[], timeoutMs?: number, input?: string): Run {
  return run('docker', ['compose', '-f', 'compose.yml', '-f', 'compose.smoke.yml', ...args], {
    env: composeEnv(s),
    cwd: deployDir,
    timeoutMs,
    ...(input !== undefined ? { input } : {}),
  });
}

/** Like `compose`, but throws with the output when the command fails. */
export function composeOk(s: Stack, args: string[], timeoutMs?: number): string {
  const result = compose(s, args, timeoutMs);
  if (result.status !== 0)
    throw new Error(
      `docker compose ${args.join(' ')} exited ${result.status}\n${result.stdout}\n${result.stderr}`,
    );
  return result.stdout;
}

/** A container's health as Docker sees it: healthy, unhealthy, starting, or none. */
export function health(s: Stack, service: string): string {
  const id = composeOk(s, ['ps', '-q', service]).trim();
  if (!id) return 'missing';
  return run('docker', ['inspect', '--format', '{{.State.Health.Status}}', id]).stdout.trim();
}

export async function until<T>(
  what: string,
  read: () => T | undefined | Promise<T | undefined>,
  timeoutMs: number,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await read();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`${what}: not after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 500));
  }
}
