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

  describe('many at once', () => {
    /** Everyone has a CV. `loaded` is whose were taken from the database; each read waits for `next`. */
    const slow = () => {
      const loaded: string[] = [];
      const waiting: (() => void)[] = [];
      const use = new GetResumeText(
        {
          file: async (userId) => {
            loaded.push(userId);
            return { ...FILE, content: Buffer.from(userId) };
          },
        },
        {
          read: async (pdf) => {
            await new Promise<void>((resolve) => waiting.push(resolve));
            return { text: `CV of ${pdf.toString()}`, pages: 1, cut: false };
          },
        },
      );
      const settle = () => new Promise((resolve) => setImmediate(resolve));
      const next = async () => {
        await settle();
        waiting.shift()!();
        await settle();
      };
      return { use, loaded, next, settle };
    };

    it('a CV is taken from the database only when its turn comes, so one at a time is in memory', async () => {
      const { use, loaded, next, settle } = slow();
      const all = ['sam', 'alex', 'kim'].map((user) => use.execute(user));
      await settle();
      expect(loaded).toEqual(['sam']);
      await next();
      expect(loaded).toEqual(['sam', 'alex']);
      await next();
      await next();
      expect(await Promise.all(all)).toMatchObject([
        { text: 'CV of sam' },
        { text: 'CV of alex' },
        { text: 'CV of kim' },
      ]);
    });

    it('a user who asks a hundred times at once has it read once, and the next user waits for that one only', async () => {
      const { use, loaded, next } = slow();
      const sam = Array.from({ length: 100 }, () => use.execute('sam'));
      const alex = use.execute('alex');
      await next();
      expect(new Set((await Promise.all(sam)).map((cv) => (cv as { text: string }).text))).toEqual(
        new Set(['CV of sam']),
      );
      await next();
      expect(await alex).toMatchObject({ text: 'CV of alex' });
      expect(loaded).toEqual(['sam', 'alex']);
    });

    it('is busy when five users are in line already, and free again after', async () => {
      const { use, loaded, next } = slow();
      const five = ['a', 'b', 'c', 'd', 'e'].map((user) => use.execute(user));
      expect(await use.execute('f')).toBe('busy');
      for (const _ of five) await next();
      await Promise.all(five);
      expect(loaded).not.toContain('f');
      const later = use.execute('f');
      await next();
      expect(await later).toMatchObject({ text: 'CV of f' });
    });

    it('one read that fails is an error for its user alone', async () => {
      let first = true;
      const use = new GetResumeText(onlySam, {
        read: async () => {
          if (!first) return { text: 'Developer', pages: 1, cut: false };
          first = false;
          throw new Error('could not start');
        },
      });
      await expect(use.execute('sam')).rejects.toThrow('could not start');
      expect(await use.execute('sam')).toMatchObject({ text: 'Developer' });
    });
  });
});
