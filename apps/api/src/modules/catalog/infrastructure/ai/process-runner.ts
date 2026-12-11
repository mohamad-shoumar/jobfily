import { spawn } from 'node:child_process';

/** One run of a program: its arguments as a list (never a shell line) and the text for its stdin. */
export interface ProcessRequest {
  command: string;
  args: readonly string[];
  cwd: string;
  /** The program's whole environment. */
  env: Record<string, string | undefined>;
  stdin: string;
  /** The program is stopped (SIGKILL) once it runs this long. */
  timeoutMs: number;
  /** The program is stopped once its stdout grows past this many bytes. */
  maxOutputBytes: number;
}

export interface ProcessResult {
  /** null when the program was stopped by a signal. */
  exitCode: number | null;
  signal: string | null;
  /** At most maxOutputBytes of it. stderr is never kept: it may echo the input. */
  stdout: string;
  timedOut: boolean;
  tooLarge: boolean;
}

/** Runs a program and waits for it. Rejects only when it can't be started (the error's `code`, e.g. ENOENT). */
export type ProcessRunner = (request: ProcessRequest) => Promise<ProcessResult>;

/**
 * ProcessRunner on node:child_process, with no shell: each argument reaches the program as it is. The
 * program leads its own process group (`detached`), so Ctrl-C in our terminal does not reach it and a
 * call already paid for can finish, and a stop ends whatever it started too (a wrapper script's CLI).
 */
export const spawnProcess: ProcessRunner = (request) =>
  new Promise((resolve, reject) => {
    const child = spawn(request.command, [...request.args], {
      cwd: request.cwd,
      env: request.env,
      detached: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'ignore'],
      windowsHide: true,
    });
    const chunks: Buffer[] = [];
    let bytes = 0;
    let timedOut = false;
    let tooLarge = false;
    const stop = () => {
      try {
        process.kill(-child.pid!, 'SIGKILL');
      } catch {
        child.kill('SIGKILL'); // the group is gone already
      }
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, request.timeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      const room = request.maxOutputBytes - bytes;
      if (chunk.length > room) {
        chunks.push(chunk.subarray(0, room));
        bytes += room;
        tooLarge = true;
        stop();
        return;
      }
      chunks.push(chunk);
      bytes += chunk.length;
    });
    // A program that exits without reading all of its input closes the pipe early: not an error.
    child.stdin.on('error', () => undefined);
    child.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on('close', (exitCode, signal) => {
      clearTimeout(timer);
      resolve({
        exitCode,
        signal,
        stdout: Buffer.concat(chunks).toString('utf8'),
        timedOut,
        tooLarge: tooLarge && !timedOut,
      });
    });
    child.stdin.end(request.stdin);
  });
