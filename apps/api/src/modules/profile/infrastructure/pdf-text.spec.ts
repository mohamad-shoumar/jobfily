import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { createDeflate, deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { MAX_RESUME_PAGES, MAX_RESUME_TEXT } from '../domain/resume-text.js';
import { ChildProcessPdfText, sandbox } from './pdf-text.js';

// Real PDFs of made-up people, printed by Chromium (`encrypted` and `owner-locked` then encrypted
// with pypdf, AES-256), read by the real library in its own process.
const fixture = (name: string) =>
  readFileSync(new URL(`./__fixtures__/${name}.pdf`, import.meta.url));

/** A small PDF from its objects, numbered from 1; the first is the catalog. */
function pdf(objects: (string | Buffer)[]): Buffer {
  const parts = [Buffer.from('%PDF-1.7\n')];
  const offsets: number[] = [];
  const size = () => parts.reduce((n, p) => n + p.length, 0);
  for (const [i, object] of objects.entries()) {
    offsets.push(size());
    parts.push(Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(object), Buffer.from('\nendobj\n'));
  }
  const start = size();
  const rows = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  parts.push(
    Buffer.from(
      `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${rows}` +
        `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF\n`,
    ),
  );
  return Buffer.concat(parts);
}

const stream = (data: Buffer, filter = '') =>
  Buffer.concat([
    Buffer.from(`<< /Length ${data.length} ${filter} >>\nstream\n`),
    data,
    Buffer.from('\nendstream'),
  ]);

/** A document of one page per content stream. */
function pages(contents: Buffer[]): Buffer {
  const kid = (i: number) => 4 + 2 * i;
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${contents.length} /Kids [${contents.map((_, i) => `${kid(i)} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    ...contents.flatMap((content, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${kid(i) + 1} 0 R
        /Resources << /Font << /F1 3 0 R >> >> >>`,
      content,
    ]),
  ]);
}
const says = (text: string) =>
  stream(Buffer.from(`BT /F1 10 Tf 12 TL 40 750 Td ${text.replace(/.+/g, '($&) Tj T*')} ET`));

/** 512 MB of spaces, compressed twice: a few kilobytes. */
async function bomb(): Promise<Buffer> {
  const deflate = createDeflate({ level: 9 });
  const out: Buffer[] = [];
  deflate.on('data', (c: Buffer) => out.push(c));
  const chunk = Buffer.alloc(16 * 1024 * 1024, ' ');
  for (let i = 0; i < 32; i++)
    if (!deflate.write(chunk)) await new Promise((r) => deflate.once('drain', r));
  deflate.end();
  await new Promise((r) => deflate.once('end', r));
  return pages([stream(deflateSync(Buffer.concat(out)), '/Filter [/FlateDecode /FlateDecode]')]);
}

describe('reading the text of a PDF', { timeout: 30_000 }, () => {
  const reader = new ChildProcessPdfText();
  const read = async (content: Buffer) => {
    const result = await reader.read(content);
    if (result === null) throw new Error('unreadable');
    return result;
  };

  it('a one-column CV: each line of the page on its own line, in order', async () => {
    const { text, pages, cut } = await read(fixture('one-column'));
    expect({ pages, cut }).toEqual({ pages: 1, cut: false });
    const lines = text.trim().split('\n');
    expect(lines[0]).toBe('Sam Example');
    const at = (line: string) => lines.indexOf(line);
    expect(at('Software Engineer, Example Software Ltd, London, UK')).toBeGreaterThan(0);
    expect(at('March 2022 - Present')).toBe(
      at('Software Engineer, Example Software Ltd, London, UK') + 1,
    );
    expect(at('July 2020 - February 2022')).toBeGreaterThan(at('March 2022 - Present'));
    expect(text).toContain(
      'BSc Computer Science, University of Example, September 2017 - June 2020',
    );
  });

  it('a two-column CV: one column after the other, never lines of both mixed', async () => {
    const lines = (await read(fixture('two-columns'))).text.trim().split('\n');
    expect(lines).toContain('Example Labs 03/2022 – Present');
    expect(lines).toContain('Sample Systems 09/2019 – 02/2022');
    expect(lines).toContain('University of Example 2016 – 2019');
    expect(lines.slice(lines.indexOf('Skills'), lines.indexOf('Languages'))).toEqual([
      'Skills',
      'Go',
      'PostgreSQL',
      'Kubernetes',
    ]);
    expect(lines.indexOf('English (fluent)')).toBeLessThan(lines.indexOf('Experience'));
  });

  it('a scanned page has no text', async () => {
    expect((await read(fixture('scanned'))).text.trim()).toBe('');
  });

  it('a PDF that needs a password to open is unreadable; one locked only against editing reads', async () => {
    expect(await reader.read(fixture('encrypted'))).toBeNull();
    expect((await read(fixture('owner-locked'))).text).toContain('Example Labs');
  });

  it('a cut-off or garbage file is unreadable, and the next one still reads', async () => {
    const whole = fixture('one-column');
    expect(await reader.read(whole.subarray(0, 2000))).toBeNull();
    expect(await reader.read(Buffer.from('%PDF-1.7\nnothing here'))).toBeNull();
    expect(await reader.read(Buffer.alloc(0))).toBeNull();
    expect((await read(whole)).text).toContain('Sam Example');
  });

  it('a few kilobytes that unpack to hundreds of megabytes are stopped by the memory limit, well before the time limit', async () => {
    const hostile = await bomb();
    expect(hostile.length).toBeLessThan(20_000);
    const started = performance.now();
    const patient = new ChildProcessPdfText({ timeoutMs: 25_000 });
    expect(await patient.read(hostile)).toBeNull();
    expect(performance.now() - started).toBeLessThan(15_000);
  });

  it('is stopped once it has run for the time limit', async () => {
    const hurried = new ChildProcessPdfText({ timeoutMs: 1 });
    expect(await hurried.read(fixture('one-column'))).toBeNull();
  });

  it('reads at most 20 pages, and says some were left', async () => {
    const many = Array.from({ length: MAX_RESUME_PAGES + 1 }, (_, i) => says(`Page ${i + 1}.`));
    const all = await read(pages(many.slice(0, MAX_RESUME_PAGES)));
    expect(all).toMatchObject({ pages: 20, cut: false });
    expect(all.text).toContain('Page 20.');
    const some = await read(pages(many));
    expect(some).toMatchObject({ pages: 21, cut: true });
    expect(some.text).not.toContain('Page 21.');
  });

  it('stops at the page where the text passes 30,000 characters', async () => {
    const long = says(Array.from({ length: 60 }, () => 'x'.repeat(100)).join('\n'));
    const {
      text,
      pages: n,
      cut,
    } = await read(pages([long, long, long, long, long, says('The end.')]));
    expect({ n, cut }).toEqual({ n: 6, cut: true });
    expect(text.length).toBeGreaterThan(MAX_RESUME_TEXT);
    expect(text).not.toContain('The end.');
  });

  it('reads one PDF at a time, each with its own answer', async () => {
    const texts = await Promise.all(
      ['one-column', 'two-columns', 'one-column'].map(async (f) => (await read(fixture(f))).text),
    );
    expect(texts.map((t) => t.split('\n')[0])).toEqual([
      'Sam Example',
      'Robin Example',
      'Sam Example',
    ]);
  });

  it('the process that reads it has no network, no files, no other process and none of our settings', async () => {
    const attempts = `
      const tries = {
        file: () => require('node:fs').readFileSync('/etc/hosts'),
        write: () => require('node:fs').writeFileSync('/tmp/jobfily-sandbox-test', 'x'),
        process: () => require('node:child_process').execFileSync('/bin/ls'),
        code: () => eval('1 + 1'),
        network: () => fetch('http://127.0.0.1:43199'),
      };
      const result = { secret: process.env.PDF_TEST_SECRET ?? 'none' };
      (async () => {
        for (const [name, attempt] of Object.entries(tries)) {
          try { await attempt(); result[name] = 'allowed'; }
          catch (e) { result[name] = e.code ?? e.cause?.code ?? e.name; }
        }
        console.log(JSON.stringify(result));
      })();`;
    process.env.PDF_TEST_SECRET = 'made-up';
    try {
      const { args, options } = sandbox();
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [...args, '--eval', attempts],
        options,
      );
      expect(JSON.parse(stdout)).toEqual({
        secret: 'none',
        file: 'ERR_ACCESS_DENIED',
        write: 'ERR_ACCESS_DENIED',
        process: 'ERR_ACCESS_DENIED',
        code: 'EvalError',
        network: 'ERR_ACCESS_DENIED',
      });
    } finally {
      delete process.env.PDF_TEST_SECRET;
    }
  });
});
