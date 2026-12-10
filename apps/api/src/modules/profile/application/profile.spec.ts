import { beforeEach, describe, expect, it } from 'vitest';
import { fixedClock } from '../../../shared/clock.js';
import type { ChangeRefusal, StoredProfile } from '../domain/profile.js';
import { emptyProfile } from '../domain/profile.js';
import { sha256Of } from '../domain/resume.js';
import type { ProfileStore } from './ports/profiles.js';
import type { ResumeFile, ResumeInfo, ResumeStore } from './ports/resumes.js';
import {
  DeleteResume,
  GetProfile,
  GetResume,
  type ProfileView,
  UpdateProfile,
  UploadResume,
} from './profile.js';

const T1 = new Date('2026-12-04T10:00:00Z');
const T2 = new Date('2026-12-05T10:00:00Z');
const SAM = 'sam';
const ALEX = 'alex';

class MemoryProfiles implements ProfileStore {
  rows = new Map<string, StoredProfile>();
  async find(userId: string) {
    return this.rows.get(userId) ?? null;
  }
  async change(userId: string, at: Date, update: (current: StoredProfile) => StoredProfile) {
    const next = update(this.rows.get(userId) ?? emptyProfile(at));
    this.rows.set(userId, next);
    return next;
  }
}

class MemoryResumes implements ResumeStore {
  rows = new Map<string, ResumeFile>();
  async info(userId: string) {
    const r = this.rows.get(userId);
    return r ? { fileName: r.fileName, sizeBytes: r.sizeBytes, uploadedAt: r.uploadedAt } : null;
  }
  async file(userId: string) {
    return this.rows.get(userId) ?? null;
  }
  async save(userId: string, file: ResumeFile): Promise<ResumeInfo> {
    this.rows.set(userId, file);
    return (await this.info(userId))!;
  }
  async delete(userId: string) {
    this.rows.delete(userId);
  }
}

const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n');

/** A save that was not refused. */
function saved(result: ProfileView | ChangeRefusal): ProfileView {
  if (typeof result === 'string') throw new Error(`refused: ${result}`);
  return result;
}

describe('profile use cases', () => {
  let profiles: MemoryProfiles;
  let resumes: MemoryResumes;

  beforeEach(() => {
    profiles = new MemoryProfiles();
    resumes = new MemoryResumes();
  });

  it('GetProfile: nothing saved is a null profile and no CV', async () => {
    expect(await new GetProfile(profiles, resumes).execute(SAM)).toEqual({
      profile: null,
      resume: null,
    });
  });

  it('UpdateProfile merges the groups and sets onboarded once; another user is untouched', async () => {
    const at = (t: Date) => new UpdateProfile(profiles, resumes, fixedClock(t));
    await at(T1).execute(SAM, {
      field: 'finance',
      answers: { home: { city: 'Porto' }, notes: 'Hi' },
      onboarded: true,
    });
    const { profile } = saved(
      await at(T2).execute(SAM, {
        answers: { home: { country: 'PT' } },
        onboarded: true,
      }),
    );
    expect(profile).toEqual({
      field: 'finance',
      answers: { home: { country: 'PT' }, notes: 'Hi' },
      onboardedAt: T1,
      fieldNotifyAt: null,
      createdAt: T1,
      updatedAt: T2,
    });
    expect(await profiles.find(ALEX)).toBeNull();
  });

  it('UpdateProfile keeps a request to be emailed for a field with no jobs yet', async () => {
    const view = await new UpdateProfile(profiles, resumes, fixedClock(T1)).execute(SAM, {
      field: 'finance',
      notifyWhenFieldOpens: true,
    });
    expect(view).toMatchObject({ profile: { field: 'finance', fieldNotifyAt: T1 } });
  });

  it('UpdateProfile refuses a request to be emailed about software, and saves nothing of the patch', async () => {
    const update = new UpdateProfile(profiles, resumes, fixedClock(T1));
    expect(
      await update.execute(SAM, {
        field: 'software',
        answers: { notes: 'Hi' },
        notifyWhenFieldOpens: true,
      }),
    ).toBe('field_not_waiting');
    expect(await profiles.find(SAM)).toBeNull();
  });

  it('UpdateProfile answers with the CV the user already has', async () => {
    await new UploadResume(resumes, fixedClock(T1), 1000).execute(SAM, {
      fileName: 'cv.pdf',
      content: PDF,
    });
    const view = saved(await new UpdateProfile(profiles, resumes, fixedClock(T2)).execute(SAM, {}));
    expect(view.resume).toEqual({ fileName: 'cv.pdf', sizeBytes: PDF.length, uploadedAt: T1 });
  });

  describe('UploadResume', () => {
    const upload = (content: Buffer, max = 1000) =>
      new UploadResume(resumes, fixedClock(T1), max).execute(SAM, { fileName: 'cv.pdf', content });

    it('keeps a PDF with its size and SHA-256, and a new upload replaces it', async () => {
      expect(await upload(PDF)).toEqual({
        fileName: 'cv.pdf',
        sizeBytes: PDF.length,
        uploadedAt: T1,
      });
      expect(resumes.rows.get(SAM)?.sha256).toEqual(sha256Of(PDF));
      const second = Buffer.concat([PDF, Buffer.from('% second\n')]);
      await upload(second);
      expect((await new GetResume(resumes).execute(SAM))?.content).toEqual(second);
    });

    it('refuses what is not a PDF, an empty body included, and keeps nothing', async () => {
      expect(await upload(Buffer.from('PK\x03\x04'))).toBe('not_pdf');
      expect(await upload(Buffer.alloc(0))).toBe('not_pdf');
      expect(resumes.rows.size).toBe(0);
    });

    it('refuses a file over the limit; one at the limit is kept', async () => {
      expect(await upload(PDF, PDF.length - 1)).toBe('too_large');
      expect(await upload(PDF, PDF.length)).toMatchObject({ sizeBytes: PDF.length });
    });
  });

  it('DeleteResume removes the CV, and deleting none is no error', async () => {
    await new UploadResume(resumes, fixedClock(T1), 1000).execute(SAM, {
      fileName: 'cv.pdf',
      content: PDF,
    });
    await new DeleteResume(resumes).execute(SAM);
    await new DeleteResume(resumes).execute(SAM);
    expect(await new GetResume(resumes).execute(SAM)).toBeNull();
  });
});
