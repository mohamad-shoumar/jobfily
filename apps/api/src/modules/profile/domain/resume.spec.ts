import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  cleanFileName,
  DEFAULT_FILE_NAME,
  isPdf,
  MAX_FILE_NAME_LENGTH,
  sha256Of,
} from './resume.js';

describe('isPdf', () => {
  it('takes bytes that start with %PDF-', () => {
    expect(isPdf(Buffer.from('%PDF-1.7\n%...'))).toBe(true);
    expect(isPdf(Buffer.from('%PDF-'))).toBe(true);
  });

  it('refuses anything else: empty, too short, another file, the marker later on', () => {
    expect(isPdf(Buffer.alloc(0))).toBe(false);
    expect(isPdf(Buffer.from('%PDF'))).toBe(false);
    expect(isPdf(Buffer.from('PK\x03\x04 a zip, or a .docx'))).toBe(false);
    expect(isPdf(Buffer.from(' %PDF-1.7'))).toBe(false);
    expect(isPdf(Buffer.from('%pdf-1.7'))).toBe(false);
  });
});

describe('sha256Of', () => {
  it('is the SHA-256 of the bytes, 32 bytes long', () => {
    const bytes = Buffer.from('%PDF-1.7');
    expect(sha256Of(bytes)).toEqual(createHash('sha256').update(bytes).digest());
    expect(sha256Of(bytes)).toHaveLength(32);
  });
});

describe('cleanFileName', () => {
  it('decodes the URI-encoded header and keeps a good name as it is', () => {
    expect(cleanFileName('Sam%20Lee%20CV.pdf')).toBe('Sam Lee CV.pdf');
    expect(cleanFileName(encodeURIComponent('Curr\u00edculo S\u00e3o Paulo.pdf'))).toBe(
      'Curr\u00edculo S\u00e3o Paulo.pdf',
    );
  });

  it('no header, or nothing usable left, is cv.pdf', () => {
    expect(cleanFileName(undefined)).toBe(DEFAULT_FILE_NAME);
    expect(cleanFileName('')).toBe('cv.pdf');
    expect(cleanFileName('   ')).toBe('cv.pdf');
    expect(cleanFileName('.pdf')).toBe('cv.pdf');
    expect(cleanFileName('%22%22')).toBe('cv.pdf');
    expect(cleanFileName('folder/')).toBe('cv.pdf');
  });

  it('keeps the base name only, from either kind of path', () => {
    expect(cleanFileName('..%2F..%2Fetc%2Fpasswd')).toBe('passwd.pdf');
    expect(cleanFileName(encodeURIComponent('C:\\Users\\sam\\cv final.pdf'))).toBe('cv final.pdf');
  });

  it('drops control characters, quotes, direction marks and leading dots', () => {
    expect(cleanFileName(encodeURIComponent('a"b\'c`d\r\ne\u0000.pdf'))).toBe('abcde.pdf');
    expect(cleanFileName(encodeURIComponent('cv\u202efdp.exe'))).toBe('cvfdp.exe.pdf');
    expect(cleanFileName('.hidden.pdf')).toBe('hidden.pdf');
    expect(cleanFileName('...')).toBe('cv.pdf');
  });

  it('ends in .pdf: added when missing, kept in its own case when there', () => {
    expect(cleanFileName('resume')).toBe('resume.pdf');
    expect(cleanFileName('resume.docx')).toBe('resume.docx.pdf');
    expect(cleanFileName('RESUME.PDF')).toBe('RESUME.PDF');
  });

  it('reads a header that is not valid URI encoding as it came', () => {
    expect(cleanFileName('100%.pdf')).toBe('100%.pdf');
    expect(cleanFileName('%E0%A4%A.pdf')).toBe('%E0%A4%A.pdf');
  });

  it('is at most 200 characters, .pdf included, and never cuts a character in half', () => {
    const long = cleanFileName('a'.repeat(500));
    expect(long).toHaveLength(MAX_FILE_NAME_LENGTH);
    expect(long.endsWith('.pdf')).toBe(true);
    const emoji = cleanFileName(encodeURIComponent('\u{1F600}'.repeat(300) + '.pdf'));
    expect(Array.from(emoji)).toHaveLength(MAX_FILE_NAME_LENGTH);
    expect(emoji).toBe('\u{1F600}'.repeat(196) + '.pdf');
  });
});
