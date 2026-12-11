import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { spawnProcess, type ProcessRequest } from './process-runner.js';

// The runner under test starts real child processes; the child is Node itself running a short
// script, so no outside program is needed.

let cwd: string;
beforeEach(() => {
  cwd = realpathSync(mkdtempSync(join(tmpdir(), 'jobfily-runner-')));
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

const node = (script: string, overrides: Partial<ProcessRequest> = {}): ProcessRequest => ({
  command: process.execPath,
  args: ['-e', script],
  cwd,
  stdin: '',
  env: process.env,
  timeoutMs: 10_000,
  maxOutputBytes: 1_000_000,
  ...overrides,
});

describe('spawnProcess', () => {
  it('writes stdin to the child and returns its stdout and exit status', async () => {
    const result = await spawnProcess(
      node(
        'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{process.stdout.write(s.toUpperCase());process.exit(3)})',
        { stdin: 'a posting' },
      ),
    );
    expect(result).toEqual({
      exitCode: 3,
      signal: null,
      stdout: 'A POSTING',
      timedOut: false,
      tooLarge: false,
    });
  });

  it('runs in the given working directory', async () => {
    const result = await spawnProcess(node('process.stdout.write(process.cwd())'));
    expect(realpathSync(result.stdout)).toBe(cwd);
  });

  it('passes each argument as it is, with no shell to expand it', async () => {
    const tricky = '$(echo hacked) `id` ; rm -rf / && echo "quoted" | cat';
    const result = await spawnProcess({
      ...node('process.stdout.write(process.argv[1])'),
      args: ['-e', 'process.stdout.write(process.argv[1])', tricky],
    });
    expect(result.stdout).toBe(tricky);
  });

  it('stops a child that runs past the timeout and says so', async () => {
    const started = Date.now();
    const result = await spawnProcess(node('setInterval(() => {}, 1000)', { timeoutMs: 200 }));
    expect(result.timedOut).toBe(true);
    expect(result.exitCode).toBeNull();
    expect(Date.now() - started).toBeLessThan(5_000);
  });

  it('stops what the child started too, so a wrapper script leaves nothing running', async () => {
    const started = Date.now();
    const result = await spawnProcess(
      node(
        'const c=require("node:child_process").spawn(process.execPath,["-e","setTimeout(()=>{},30000)"],{stdio:"inherit"});process.stdout.write(String(c.pid));setInterval(()=>{},1000)',
        { timeoutMs: 2_000 },
      ),
    );
    expect(result.timedOut).toBe(true);
    // The grandchild holds the same stdout: waiting for it would take its 30 seconds.
    expect(Date.now() - started).toBeLessThan(10_000);
    // A stopped process keeps its number for a moment, until the system clears it.
    const grandchild = Number(result.stdout);
    expect(grandchild).toBeGreaterThan(0);
    await vi.waitFor(() => expect(() => process.kill(grandchild, 0)).toThrow(/ESRCH/), 2_000);
  });

  it('runs the child in a process group of its own, so Ctrl-C in the terminal does not cut a call short', async () => {
    const result = await spawnProcess(
      node(
        'process.stdout.write(require("node:child_process").execFileSync("ps",["-o","pgid=","-p",String(process.pid)]).toString().trim()+" "+process.pid)',
      ),
    );
    const [group, pid] = result.stdout.split(' ');
    expect(group).toBe(pid);
  });

  it('gives the child the environment it was handed, and nothing else', async () => {
    const result = await spawnProcess(
      node('process.stdout.write([process.env.GIVEN, process.env.HOME].join())', {
        env: { GIVEN: 'yes' },
      }),
    );
    expect(result.stdout).toBe('yes,');
  });

  it('stops a child whose output grows past the cap, and keeps no more than the cap', async () => {
    const result = await spawnProcess(
      node('setInterval(() => process.stdout.write("x".repeat(1000)), 1)', {
        maxOutputBytes: 5_000,
      }),
    );
    expect(result.tooLarge).toBe(true);
    expect(result.timedOut).toBe(false);
    expect(Buffer.byteLength(result.stdout)).toBeLessThanOrEqual(5_000);
  });

  it('never returns what the child wrote to stderr', async () => {
    const result = await spawnProcess(
      node('process.stderr.write("the prompt and a secret");process.stdout.write("ok")'),
    );
    expect(result.stdout).toBe('ok');
    expect(JSON.stringify(result)).not.toContain('secret');
  });

  it('a program that is not there rejects with its error code', async () => {
    await expect(
      spawnProcess({ ...node(''), command: join(cwd, 'no-such-program') }),
    ).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('a child that exits without reading its input is not an error', async () => {
    const result = await spawnProcess(node('process.exit(0)', { stdin: 'x'.repeat(1_000_000) }));
    expect(result.exitCode).toBe(0);
  });
});
