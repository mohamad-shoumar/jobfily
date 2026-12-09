import type { Readable } from 'node:stream';

/** Whether a Content-Type header names a PDF: the media type only, any case, parameters ignored. */
export function isPdfContentType(header: string | string[] | undefined): boolean {
  if (typeof header !== 'string') return false;
  return header.split(';')[0]!.trim().toLowerCase() === 'application/pdf';
}

/**
 * The Content-Length header as a number of bytes; null when absent or not a plain whole number (a
 * chunked upload has none, and the reader's own count then decides).
 */
export function declaredLength(header: string | string[] | undefined): number | null {
  if (typeof header !== 'string' || !/^\d{1,16}$/.test(header.trim())) return null;
  return Number(header.trim());
}

/**
 * Reads a request body of at most `max` bytes. As soon as the count passes `max` it stops keeping
 * the bytes and answers 'too_large' at once; what is still arriving is read and dropped, so memory
 * never holds more than `max` bytes, and the client, still sending, gets the answer rather than a
 * closed connection.
 */
export function readCapped(stream: Readable, max: number): Promise<Buffer | 'too_large'> {
  // Already read to the end (by something else): nothing more will come, so never wait for it.
  if (stream.readableEnded) return Promise.resolve(Buffer.alloc(0));
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    let settled = false;
    const done = (finish: () => void) => {
      if (settled) return;
      settled = true;
      stream.off('data', onData);
      stream.off('end', onEnd);
      stream.off('error', onError);
      stream.off('aborted', onAborted);
      stream.off('close', onClose);
      finish();
    };
    const onData = (chunk: Buffer | string) => {
      const bytes = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += bytes.length;
      if (size > max) {
        chunks.length = 0;
        // Keep the stream flowing with nothing listening, so the rest is dropped, not buffered.
        stream.resume();
        done(() => resolve('too_large'));
        return;
      }
      chunks.push(bytes);
    };
    const onEnd = () => done(() => resolve(Buffer.concat(chunks, size)));
    const onError = (error: Error) => done(() => reject(error));
    const onAborted = () => done(() => reject(new Error('the upload was cut off')));
    const onClose = () => done(() => reject(new Error('the upload was cut off')));
    stream.on('data', onData);
    stream.on('end', onEnd);
    stream.on('error', onError);
    stream.on('aborted', onAborted);
    stream.on('close', onClose);
  });
}

/**
 * A Content-Disposition that downloads the file under its name: `filename` in plain ASCII for old
 * clients (anything else, quotes and backslashes made "_"), and `filename*` with the name itself,
 * UTF-8 percent-encoded (RFC 6266, RFC 8187).
 */
export function attachment(fileName: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
