import type { Clock } from '../../../shared/clock.js';
import {
  applyChange,
  type ChangeRefusal,
  type ProfileChange,
  refuseChange,
  type StoredProfile,
} from '../domain/profile.js';
import { isPdf, sha256Of } from '../domain/resume.js';
import type { ProfileStore } from './ports/profiles.js';
import type { ResumeFile, ResumeInfo, ResumeStore } from './ports/resumes.js';

/**
 * The signed-in user's profile and CV. Every use case takes the user id from the session, first,
 * and touches only that user's rows (data rule 7). Nothing is filled in by default: an answer never
 * given stays blank.
 */

/** The profile, or null when nothing is saved, and the CV's details, which may exist without it. */
export interface ProfileView {
  profile: StoredProfile | null;
  resume: ResumeInfo | null;
}

export class GetProfile {
  constructor(
    private readonly profiles: ProfileStore,
    private readonly resumes: ResumeStore,
  ) {}

  async execute(userId: string): Promise<ProfileView> {
    const [profile, resume] = await Promise.all([
      this.profiles.find(userId),
      this.resumes.info(userId),
    ]);
    return { profile, resume };
  }
}

/** Thrown inside the save to roll it back, so a refused change leaves nothing, not even a new row. */
class Refused extends Error {
  constructor(readonly why: ChangeRefusal) {
    super(why);
  }
}

/**
 * Saves one PATCH: each answer group given replaces the saved one whole, a group left out is kept,
 * a field given (null included) replaces the saved one, `onboarded` sets the date only once, and
 * `notifyWhenFieldOpens` keeps or clears the request to be emailed (domain/profile.ts). The change
 * comes checked from the interface (packages/shared ProfilePatch). A change the saved profile
 * refuses (asking to be emailed about software, or about no field) saves nothing and answers why.
 */
export class UpdateProfile {
  constructor(
    private readonly profiles: ProfileStore,
    private readonly resumes: ResumeStore,
    private readonly clock: Clock,
  ) {}

  async execute(userId: string, change: ProfileChange): Promise<ProfileView | ChangeRefusal> {
    const at = this.clock.now();
    let profile: StoredProfile;
    try {
      // Judged on the row as it is held for the save, so two saves at once cannot slip past it.
      profile = await this.profiles.change(userId, at, (current) => {
        const why = refuseChange(current, change);
        if (why) throw new Refused(why);
        return applyChange(current, change, at);
      });
    } catch (error) {
      if (error instanceof Refused) return error.why;
      throw error;
    }
    return { profile, resume: await this.resumes.info(userId) };
  }
}

export type UploadRefusal = 'not_pdf' | 'too_large';

/** Saves an uploaded CV, replacing any before. Only a PDF of at most `maxBytes` is kept. */
export class UploadResume {
  constructor(
    private readonly resumes: ResumeStore,
    private readonly clock: Clock,
    private readonly maxBytes: number,
  ) {}

  async execute(
    userId: string,
    upload: { fileName: string; content: Buffer },
  ): Promise<ResumeInfo | UploadRefusal> {
    const { content } = upload;
    if (content.length > this.maxBytes) return 'too_large';
    if (!isPdf(content)) return 'not_pdf';
    const file: ResumeFile = {
      fileName: upload.fileName,
      sizeBytes: content.length,
      sha256: sha256Of(content),
      content,
      uploadedAt: this.clock.now(),
    };
    return this.resumes.save(userId, file);
  }
}

export class GetResume {
  constructor(private readonly resumes: ResumeStore) {}

  execute(userId: string): Promise<ResumeFile | null> {
    return this.resumes.file(userId);
  }
}

/** Deletes the CV. Deleting when there is none is not an error: the result is the same. */
export class DeleteResume {
  constructor(private readonly resumes: ResumeStore) {}

  execute(userId: string): Promise<void> {
    return this.resumes.delete(userId);
  }
}
