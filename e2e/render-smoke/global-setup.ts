import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { request } from '@playwright/test';
import { root, until } from '../smoke/stack.js';
import {
  appEnv,
  docker,
  dockerOk,
  echoScript,
  freePort,
  frontProxyScript,
  PUBLIC_ORIGIN,
  removeAll,
  type RenderStack,
} from './render.js';

/** Runs a docker command without blocking, so two can run at once. */
function dockerAsync(args: string[]): Promise<{ status: number | null; output: string }> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, { cwd: root });
    let output = '';
    child.stdout.on('data', (d: Buffer) => (output += d.toString()));
    child.stderr.on('data', (d: Buffer) => (output += d.toString()));
    child.on('close', (status) => resolve({ status, output }));
  });
}

/**
 * Builds the Dockerfile's default (last) stage, the one Render builds, and runs it the way
 * render.yaml does, against a throwaway Postgres 16 on a network of its own:
 *   - `jobfily migrate up` twice at once (the web service's and the worker's pre-deploy command);
 *   - the web service: the image's own command, with PORT=10000, published on a free local port;
 *   - the worker: `jobfily worker`;
 *   - a stand-in for Render's front proxy (front-proxy.mjs) in front of the web service, and another
 *     in front of Caddyfile.render with an echoing stand-in for the api, to see what reaches the api.
 * Nothing is kept on disk; teardown removes every container and the network.
 * RENDER_SMOKE_KEEP=1 leaves them running.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  const name = `jobfily-render-smoke-${randomBytes(3).toString('hex')}`;
  const [webPort, frontPort, echoPort] = [await freePort(), await freePort(), await freePort()];
  const s: RenderStack = {
    name,
    network: name,
    image: 'jobfily-render:smoke',
    webUrl: `http://127.0.0.1:${webPort}`,
    frontUrl: `http://127.0.0.1:${frontPort}`,
    echoUrl: `http://127.0.0.1:${echoPort}`,
    publicOrigin: PUBLIC_ORIGIN,
  };
  console.log(`render smoke: ${name}, web service at ${s.webUrl}`);

  const teardown = async () => {
    const results = join(root, 'e2e/test-results');
    mkdirSync(results, { recursive: true });
    for (const c of ['web', 'worker', 'front', 'echo-caddy'])
      writeFileSync(
        join(results, `render-smoke-${c}.log`),
        docker(['logs', '--timestamps', `${name}-${c}`]).stdout +
          docker(['logs', `${name}-${c}`]).stderr,
      );
    if (process.env.RENDER_SMOKE_KEEP === '1') {
      console.log(`render smoke: left running; containers and network named ${name}*`);
      return;
    }
    removeAll(s);
  };

  try {
    // No --target: Render cannot choose one, so the last stage must be the right image.
    dockerOk(
      [
        'build',
        '-t',
        s.image,
        '--build-arg',
        'VITE_HOSTING=Render, Frankfurt (EU)',
        '--build-arg',
        'VITE_MAIL_PROVIDER=Resend',
        '--build-arg',
        'VITE_SOURCE_CODE_URL=https://code.jobfily.example/jobfily',
        root,
      ],
      900_000,
    );
    dockerOk(['network', 'create', s.network]);
    dockerOk([
      'run',
      '-d',
      '--name',
      `${name}-db`,
      '--network',
      s.network,
      '--tmpfs',
      '/var/lib/postgresql/data',
      '-e',
      'POSTGRES_USER=jobfily',
      '-e',
      'POSTGRES_PASSWORD=jobfily',
      '-e',
      'POSTGRES_DB=jobfily',
      'postgres:16-alpine',
    ]);
    await until(
      'Postgres',
      () =>
        docker(['exec', `${name}-db`, 'pg_isready', '-U', 'jobfily', '-d', 'jobfily']).status === 0
          ? true
          : undefined,
      60_000,
    );

    // render.yaml's preDeployCommand, on both services: two runs at once on a new database.
    const migrate = ['run', '--rm', '--network', s.network, ...appEnv(s), s.image];
    const runs = await Promise.all([
      dockerAsync([...migrate, 'jobfily', 'migrate', 'up']),
      dockerAsync([...migrate, 'jobfily', 'migrate', 'up']),
    ]);
    process.env.RENDER_MIGRATE_RUNS = JSON.stringify(runs);

    dockerOk([
      'run',
      '-d',
      '--name',
      `${name}-web`,
      '--network',
      s.network,
      '-p',
      `127.0.0.1:${webPort}:10000`,
      ...appEnv(s),
      s.image,
    ]);
    dockerOk([
      'run',
      '-d',
      '--name',
      `${name}-worker`,
      '--network',
      s.network,
      ...appEnv(s),
      s.image,
      'jobfily',
      'worker',
    ]);
    const node = (container: string, script: string, publish: string[], env: string[]) =>
      dockerOk([
        'run',
        '-d',
        '--name',
        `${name}-${container}`,
        '--network',
        s.network,
        '-v',
        `${script}:/smoke/script.mjs:ro`,
        ...publish,
        ...env,
        '--entrypoint',
        'node',
        s.image,
        '/smoke/script.mjs',
      ]);
    node(
      'front',
      frontProxyScript,
      ['-p', `127.0.0.1:${frontPort}:8080`],
      ['-e', `TARGET=${name}-web:10000`],
    );
    node('echo-api', echoScript, [], []);
    dockerOk([
      'run',
      '-d',
      '--name',
      `${name}-echo-caddy`,
      '--network',
      s.network,
      '-e',
      'PORT=10000',
      '-e',
      `API_UPSTREAM=${name}-echo-api:3000`,
      '--entrypoint',
      'caddy',
      s.image,
      'run',
      '--config',
      '/etc/caddy/Caddyfile.render',
      '--adapter',
      'caddyfile',
    ]);
    node(
      'front-echo',
      frontProxyScript,
      ['-p', `127.0.0.1:${echoPort}:8080`],
      ['-e', `TARGET=${name}-echo-caddy:10000`],
    );

    const ctx = await request.newContext();
    try {
      await until(
        'the api through Caddy in the web service container',
        async () => {
          const res = await ctx.get(`${s.webUrl}/api/health`).catch(() => undefined);
          return res?.ok() && (await res.json()).database === 'up' ? true : undefined;
        },
        120_000,
      );
    } finally {
      await ctx.dispose();
    }
    process.env.RENDER_STACK = JSON.stringify(s);
    return teardown;
  } catch (error) {
    console.error(docker(['logs', '--tail', '80', `${name}-web`]).stderr);
    await teardown();
    throw error;
  }
}
