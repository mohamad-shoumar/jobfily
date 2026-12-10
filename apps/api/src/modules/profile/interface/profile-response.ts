import {
  Field,
  ProfileAnswers,
  type ProfileResponse,
  type ResumeInfo as ResumeInfoResponse,
} from '@jobfily/shared';
import type { ProfileView } from '../application/profile.js';
import type { ResumeInfo } from '../application/ports/resumes.js';

const GROUPS = ProfileAnswers.shape;

/**
 * Saved answers, read through packages/shared ProfileAnswers group by group: a group that no longer
 * fits the contract (a choice since removed from a list, say) is left out, blank, instead of failing
 * the whole profile; a key the contract does not know is dropped.
 */
export function readAnswers(saved: Readonly<Record<string, unknown>>): ProfileAnswers {
  const answers: Record<string, unknown> = {};
  for (const [group, schema] of Object.entries(GROUPS)) {
    if (saved[group] === undefined) continue;
    const parsed = schema.safeParse(saved[group]);
    if (parsed.success && parsed.data !== undefined) answers[group] = parsed.data;
  }
  return ProfileAnswers.parse(answers);
}

export const resumeResponse = (r: ResumeInfo): ResumeInfoResponse => ({
  fileName: r.fileName,
  sizeBytes: r.sizeBytes,
  uploadedAt: r.uploadedAt.toISOString(),
});

/** The answer to GET and PATCH /me/profile. A user who saved nothing gets the empty profile. */
export function profileResponse({ profile, resume }: ProfileView): ProfileResponse {
  const field = Field.safeParse(profile?.field);
  return {
    field: field.success ? field.data : null,
    answers: profile ? readAnswers(profile.answers) : {},
    resume: resume ? resumeResponse(resume) : null,
    onboardedAt: profile?.onboardedAt?.toISOString() ?? null,
    updatedAt: profile?.updatedAt.toISOString() ?? null,
    notifyWhenFieldOpens: (profile?.fieldNotifyAt ?? null) !== null,
  };
}
