import { NOT_DEVELOPER, NOT_STATED, type Role, type Tagged } from './taxonomy.js';

/** The CHECK list of postings.verdict. */
export type PostingVerdict = 'developer' | typeof NOT_DEVELOPER;

export interface Verdict {
  verdict: PostingVerdict;
  /** Why, in the posting's own words where the tagger quoted any. */
  reason: string;
}

/**
 * A posting is a developer posting unless the role tag says not_developer. A role the tagger could
 * not state is kept as developer on purpose: dropping it would hide a real job, and the posting is
 * judged again when its content changes.
 */
export function verdictFor(role: Tagged<Role | typeof NOT_DEVELOPER>): Verdict {
  if (role.value === NOT_DEVELOPER) {
    return {
      verdict: NOT_DEVELOPER,
      reason:
        role.evidence === null
          ? 'not a developer role (the tagger quoted no words)'
          : `not a developer role: "${role.evidence}"`,
    };
  }
  if (role.value === NOT_STATED) {
    return {
      verdict: 'developer',
      reason: 'role not stated by the tagger; kept as developer so a real job is not hidden',
    };
  }
  return {
    verdict: 'developer',
    reason:
      role.evidence === null
        ? `${role.value} (no words quoted)`
        : `${role.value}: "${role.evidence}"`,
  };
}
