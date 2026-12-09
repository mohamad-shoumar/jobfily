import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { attachment, declaredLength, isPdfContentType, readCapped } from './pdf-body.js';

describe('isPdfContentType', () => {
  it('takes application/pdf in any case, with parameters', () => {
    expect(isPdfContentType('application/pdf')).toBe(true);
    expect(isPdfContentType('Application/PDF')).toBe(true);
    expect(isPdfContentType('application/pdf; charset=binary')).toBe(true);
  });

  it('refuses every other type, a missing one and a repeated header', () => {
    expect(isPdfContentType(undefined)).toBe(false);
    expect(isPdfContentType('application/json')).toBe(false);
    expect(isPdfContentType('application/pdfx')).toBe(false);
    expect(isPdfContentType('multipart/form-data; boundary=x')).toBe(false);
    expect(isPdfContentType(['application/pdf'])).toBe(false);
  });
});

describe('declaredLength', () => {
  it('reads a plain whole number, and nothing else', () => {
    expect(declaredLength('5242881')).toBe(5242881);
    expect(declaredLength(' 12 ')).toBe(12);
    expect(declaredLength(undefined)).toBeNull();
    expect(declaredLength('-1')).toBeNull();
    expect(declaredLength('1e9')).toBeNull();
    expect(declaredLength('12, 12')).toBeNull();
  });
});

/** A stream that hands out `chunks` one by one, and counts how many were read. */
function chunked(chunks: Buffer[]) {
  let read = 0;
  const stream = new Readable({
    read() {
      if (read < chunks.length) this.push(chunks[read++]);
      else this.push(null);
    },
  });
  return { stream, read: () => read };
}

describe('readCapped', () => {
  it('joins the chunks of a body within the limit, the limit itself included', async () => {
    const { stream } = chunked([Buffer.from('%PDF-'), Buffer.from('1.7'), Buffer.from('\n')]);
    expect(await readCapped(stream, 9)).toEqual(Buffer.from('%PDF-1.7\n'));
  });

  it('an empty body is an empty buffer', async () => {
    expect(await readCapped(chunked([]).stream, 10)).toEqual(Buffer.alloc(0));
  });

  it('answers too_large as soon as the count passes the limit, without waiting for the end', async () => {
    // Three chunks, then the stream waits forever: only an early answer can settle.
    const parts = [Buffer.alloc(10, 1), Buffer.alloc(10, 1), Buffer.alloc(10, 1)];
    let sent = 0;
    const stream = new Readable({
      read() {
        if (sent < parts.length) this.push(parts[sent++]);
      },
    });
    expect(await readCapped(stream, 25)).toBe('too_large');
    stream.destroy();
  });

  it('a body one byte over the limit is too large', async () => {
    expect(await readCapped(chunked([Buffer.alloc(11)]).stream, 10)).toBe('too_large');
  });

  it('fails when the stream errors or is cut off', async () => {
    const broken = new Readable({
      read() {
        this.destroy(new Error('socket hang up'));
      },
    });
    await expect(readCapped(broken, 10)).rejects.toThrow('socket hang up');
    const cut = new Readable({ read() {} });
    const reading = readCapped(cut, 10);
    cut.destroy();
    await expect(reading).rejects.toThrow(/cut off/);
  });

  it('a stream something else already read to the end gives an empty buffer at once', async () => {
    const { stream } = chunked([Buffer.from('x')]);
    stream.resume();
    await new Promise((r) => stream.on('end', r));
    expect(await readCapped(stream, 10)).toEqual(Buffer.alloc(0));
  });
});

describe('attachment', () => {
  it('names a plain file in both forms', () => {
    expect(attachment('cv.pdf')).toBe(`attachment; filename="cv.pdf"; filename*=UTF-8''cv.pdf`);
  });

  it('keeps the ASCII form safe and puts the real name, encoded, in filename*', () => {
    expect(attachment('São "best" cv\\(1).pdf')).toBe(
      `attachment; filename="S_o _best_ cv_(1).pdf"; filename*=UTF-8''S%C3%A3o%20%22best%22%20cv%5C%281%29.pdf`,
    );
    expect(attachment("it's*.pdf")).toBe(
      `attachment; filename="it's*.pdf"; filename*=UTF-8''it%27s%2A.pdf`,
    );
  });
});
