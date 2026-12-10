import { isWaitingField, type ProfileField } from './fields.js';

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
  /** When they asked to be emailed once their field gets jobs; null when they have not asked. */
  fieldNotifyAt: Date | null;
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
  /** true asks to be emailed when the field gets jobs; false takes that back. */
  notifyWhenFieldOpens?: boolean;
}

/** Why a change is refused: asking to be emailed about a field that has jobs, or about no field. */
export type ChangeRefusal = 'field_not_waiting';

/** A user who has saved nothing yet, as if created at `at`. */
export function emptyProfile(at: Date): StoredProfile {
  return {
    field: null,
    answers: {},
    onboardedAt: null,
    fieldNotifyAt: null,
    createdAt: at,
    updatedAt: at,
  };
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

/** The field after the change: the one it gives, null included, else the saved one. */
const fieldAfter = (current: StoredProfile, change: ProfileChange): ProfileField | null =>
  change.field !== undefined ? change.field : current.field;

/**
 * Whether the change is refused, judged on the saved profile it would change: asking to be emailed
 * when the field opens is only for a field with no jobs yet, as the change leaves it. Null when the
 * change may be saved.
 */
export function refuseChange(current: StoredProfile, change: ProfileChange): ChangeRefusal | null {
  if (change.notifyWhenFieldOpens === true && !isWaitingField(fieldAfter(current, change)))
    return 'field_not_waiting';
  return null;
}

/**
 * When the user asked to be emailed about their field, after the change: `true` keeps the first
 * time, or sets it now; `false` clears it; a change to another field clears it, unless the same
 * change asks again (then it is a new request, timed now). Saving the same field again is no change.
 */
function notifyAfter(current: StoredProfile, change: ProfileChange, when: Date): Date | null {
  const sameField = fieldAfter(current, change) === current.field;
  const kept = sameField ? current.fieldNotifyAt : null;
  if (change.notifyWhenFieldOpens === true) return kept ?? when;
  if (change.notifyWhenFieldOpens === false) return null;
  return kept;
}

/**
 * The profile after one PATCH at `at`, once `refuseChange` has passed it. `onboarded` sets the date
 * only the first time, so finishing the onboarding again never moves it later. Every PATCH is a
 * save: `updatedAt` becomes `at`. Two first saves at once may reach the row out of clock order, so
 * a time before the row was created counts as its creation time: no date is ever earlier than
 * `createdAt`.
 */
export function applyChange(
  current: StoredProfile,
  change: ProfileChange,
  at: Date,
): StoredProfile {
  const when = at < current.createdAt ? current.createdAt : at;
  return {
    field: fieldAfter(current, change),
    answers: change.answers ? mergeAnswers(current.answers, change.answers) : current.answers,
    onboardedAt: current.onboardedAt ?? (change.onboarded ? when : null),
    fieldNotifyAt: notifyAfter(current, change, when),
    createdAt: current.createdAt,
    updatedAt: when,
  };
}
