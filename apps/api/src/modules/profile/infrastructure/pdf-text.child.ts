/**
 * Reads one PDF's text, in a process of its own that ChildProcessPdfText (pdf-text.ts) starts with
 * no file, network or process access: the PDF comes on stdin, and {text, pages, cut} goes out on
 * stdout as JSON, or null for a PDF the library refuses. Arguments: the library's address, the most
 * pages to read, the characters after which no further page is read, and the memory limit in bytes.
 *
 * It imports nothing of ours: in tests Node runs this file as it is.
 */
import { Worker } from 'node:worker_threads';
import type * as Pdfjs from 'unpdf/pdfjs';

const [library, ...limits] = process.argv.slice(2);
const [maxPages, maxText, maxBytes] = limits.map(Number) as [number, number, number];
const { getDocument } = (await import(library!)) as typeof Pdfjs;

// Node's own limit counts only JavaScript's heap, while a PDF unpacks into buffers outside it: a few
// kilobytes can ask for gigabytes. A second thread watches the whole process, because the first is
// busy while it unpacks, and stops it.
new Worker(
  `setInterval(() => {
    if (process.memoryUsage.rss() > ${maxBytes}) process.kill(process.pid, 'SIGKILL');
  }, 10);`,
  { eval: true, resourceLimits: { maxOldGenerationSizeMb: 16 } },
).unref();

// The library is loaded and the thread runs: from here on, not even those are allowed.
process.permission.drop('worker');
process.permission.drop('fs.read');

async function read(data: Uint8Array) {
  const pdf = await getDocument({
    data,
    // Text only: no fonts, forms or WebAssembly.
    disableFontFace: true,
    useSystemFonts: false,
    useWasm: false,
    enableXfa: false,
    verbosity: 0,
  }).promise;
  let text = '';
  let page = 0;
  while (page < Math.min(pdf.numPages, maxPages) && text.length <= maxText) {
    page += 1;
    const { items } = await (await pdf.getPage(page)).getTextContent();
    for (const item of items) if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
    text += '\n\n';
  }
  return { text, pages: pdf.numPages, cut: page < pdf.numPages };
}

const chunks: Buffer[] = [];
for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
// A copy with a buffer of its own: the library refuses Node's Buffer.
const result = await read(new Uint8Array(Buffer.concat(chunks))).catch(() => null);
process.stdout.write(JSON.stringify(result), () => process.exit(0));
