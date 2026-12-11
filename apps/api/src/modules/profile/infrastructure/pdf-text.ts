import { execFile } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, extname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { z } from 'zod';
import type { PdfTextReader } from '../application/ports/pdf-text-reader.js';
import { MAX_RESUME_PAGES, MAX_RESUME_TEXT, type PdfText } from '../domain/resume-text.js';

/** Next to this file: .js in the build, .ts in tests. */
const CHILD = fileURLToPath(
  new URL(`./pdf-text.child${extname(import.meta.url)}`, import.meta.url),
);
const LIBRARY = realpathSync(createRequire(import.meta.url).resolve('unpdf/pdfjs'));

const MB = 1024 * 1024;
/** An ordinary CV takes about 100 MB, most of it Node itself; the server has 512 MB. */
const MAX_MEMORY = 200 * MB;
const MAX_HEAP_MB = 96;
/** An ordinary CV takes under a second on half a CPU. */
const TIMEOUT_MS = 6_000;
/** JSON may write one character as six. */
const MAX_OUTPUT = 4 * MB;

/**
 * How the reading process runs: Node's permission model lets it read its own code and the library's
 * and start the thread that watches its memory, and nothing else (no other file, no write, no
 * network, no process). No text becomes code, and it gets none of our environment.
 */
export function sandbox() {
  return {
    args: [
      '--permission',
      '--allow-worker',
      `--allow-fs-read=${CHILD}`,
      `--allow-fs-read=${dirname(LIBRARY)}`,
      '--disallow-code-generation-from-strings',
      `--max-old-space-size=${MAX_HEAP_MB}`,
    ],
    options: { env: {}, windowsHide: true },
  };
}

const Output = z
  .object({ text: z.string(), pages: z.number().int().min(1), cut: z.boolean() })
  .nullable();

/**
 * PdfTextReader on pdf.js (the unpdf package) in a process of its own, one PDF at a time: a hostile
 * file can crash, stall or fill only that process, which is stopped at a time or a memory limit.
 */
export class ChildProcessPdfText implements PdfTextReader {
  private readonly timeoutMs: number;
  private last: Promise<unknown> = Promise.resolve();

  constructor({ timeoutMs = TIMEOUT_MS } = {}) {
    this.timeoutMs = timeoutMs;
  }

  read(pdf: Buffer): Promise<PdfText | null> {
    // Two at once would take twice the memory: each waits for the one before, however it ended.
    const next = this.last.then(() => this.run(pdf));
    this.last = next.catch(() => undefined);
    return next;
  }

  private run(pdf: Buffer): Promise<PdfText | null> {
    const { args, options } = sandbox();
    const limits = [MAX_RESUME_PAGES, MAX_RESUME_TEXT, MAX_MEMORY].map(String);
    return new Promise((resolve, reject) => {
      const child = execFile(
        process.execPath,
        [...args, CHILD, pathToFileURL(LIBRARY).href, ...limits],
        { ...options, timeout: this.timeoutMs, killSignal: 'SIGKILL', maxBuffer: MAX_OUTPUT },
        (error, stdout) => {
          // Stopped by a limit, or crashed, on this PDF.
          if (error?.signal || error?.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') resolve(null);
          // It could not start, or a fault of ours: an error, never "your CV is unreadable".
          else if (error) reject(new Error(`the PDF reader failed (${error.code})`));
          else resolve(Output.parse(JSON.parse(stdout)));
        },
      );
      // Stopped before it read all of the PDF: the callback above says so.
      child.stdin!.on('error', () => undefined);
      child.stdin!.end(pdf);
    });
  }
}
