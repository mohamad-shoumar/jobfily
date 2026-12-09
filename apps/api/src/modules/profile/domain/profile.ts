import type { ProfileField } from './fields.js';

/**
 * The answers, by group (home, contact, pay, ...). The rules here treat a group as one value: they
 * never look inside it. The interface checks each group's shape (packages/shared ProfileAnswers).
 */
export type Answers = Readonly<Record<string, unknown>>;

/** One user's saved profile. */
export interface StoredProfile {
  field: ProfileField | null;
  answers: Answers;
  /** When the onboarding was finished; null until then. */
  onboardedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** What one PATCH changes. A key left out (undefined) changes nothing. */
export interface ProfileChange {
  /** Present, null included, it replaces the saved field. */
  field?: ProfileField | null;
  /** Each group present replaces the saved group whole; a group left out is kept. */
  answers?: Answers;
  /** Marks the onboarding finished. */
  onboarded?: true;
}

/** A user who has saved nothing yet, as if created at `at`. */
export function emptyProfile(at: Date): StoredProfile {
  return { field: null, answers: {}, onboardedAt: null, createdAt: at, updatedAt: at };
}

/**
 * The saved answers with the patch's groups put in: each group the patch names replaces the saved
 * one whole (a group is never merged key by key, so a cleared answer inside it stays cleared), and
 * a group the patch leaves out is kept. A group given as null is removed: it is then blank, the
 * same as never answered.
 */
export function mergeAnswers(saved: Answers, patch: Answers): Answers {
  const merged: Record<string, unknown> = { ...saved };
  for (const [group, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (value === null) delete merged[group];
    else merged[group] = value;
  }
  return merged;
}

/**
 * The profile after one PATCH at `at`. `onboarded` sets the date only the first time, so finishing
 * the onboarding again never moves it later. Every PATCH is a save: `updatedAt` becomes `at`. Two
 * first saves at once may reach the row out of clock order, so a time before the row was created
 * counts as its creation time: no date is ever earlier than `createdAt`.
 */
export function applyChange(
  current: StoredProfile,
  change: ProfileChange,
  at: Date,
): StoredProfile {
  const when = at < current.createdAt ? current.createdAt : at;
  return {
    field: change.field !== undefined ? change.field : current.field,
    answers: change.answers ? mergeAnswers(current.answers, change.answers) : current.answers,
    onboardedAt: current.onboardedAt ?? (change.onboarded ? when : null),
    createdAt: current.createdAt,
    updatedAt: when,
  };
}
