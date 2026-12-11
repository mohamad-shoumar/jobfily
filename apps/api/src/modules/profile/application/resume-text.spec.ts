import { describe, expect, it } from 'vitest';
import type { ResumeFile, ResumeStore } from './ports/resumes.js';
import { GetResumeText } from './resume-text.js';

const FILE: ResumeFile = {
  fileName: 'cv.pdf',
  sizeBytes: 3,
  uploadedAt: new Date('2026-12-04T10:00:00Z'),
  sha256: Buffer.alloc(32),
  content: Buffer.from('cv1'),
};
const onlySam: Pick<ResumeStore, 'file'> = {
  file: async (userId) => (userId === 'sam' ? FILE : null),
};
const reader = (text: string | null) => ({
  read: async (pdf: Buffer) =>
    text === null ? null : { text: `${pdf.toString()}: ${text}`, pages: 2, cut: false },
});

describe('GetResumeText', () => {
  it("reads the user's own CV", async () => {
    expect(await new GetResumeText(onlySam, reader('Developer')).execute('sam')).toEqual({
      kind: 'text',
      text: 'cv1: Developer',
      pages: 2,
      truncated: false,
    });
  });

  it('is none when the user has no CV, whoever else has one', async () => {
    expect(await new GetResumeText(onlySam, reader('Developer')).execute('alex')).toBe('none');
  });

  it('is scanned when the PDF opens and holds no text: the user can then give another', async () => {
    const scan = { read: async () => ({ text: ' \n', pages: 1, cut: false }) };
    expect(await new GetResumeText(onlySam, scan).execute('sam')).toBe('scanned');
  });

  it('is unreadable when the PDF cannot be read', async () => {
    expect(await new GetResumeText(onlySam, reader(null)).execute('sam')).toBe('unreadable');
  });
});
