import { createSkills } from './skill-bits.js';
import type { SkillEntry, Skills } from './skill-bits.js';
import registry from './skills.json' with { type: 'json' };

export { overlap, SKILL_BITS_WIDTH, validateRegistry, createSkills } from './skill-bits.js';
export type { SkillEntry, Skills } from './skill-bits.js';
export { checkLock } from './lock.js';
export type { SkillLock } from './lock.js';

/**
 * The committed registry (`skills.json`). Add a skill at `nextFreeBit()` and to `skills.lock.json`;
 * remove one by setting `"retired": true`, never by deleting it or moving another.
 */
export const SKILLS: readonly SkillEntry[] = registry;

// Built on first use rather than at import, so the registry checks run inside a test (mutation
// testing then knows which tests cover them). index.spec.ts fails CI if the registry is broken.
let loaded: Skills | undefined;
const skills = (): Skills => (loaded ??= createSkills(SKILLS));

export const findSkill = (name: string): SkillEntry | undefined => skills().findSkill(name);
export const nameToBit = (name: string): number => skills().nameToBit(name);
export const toSkillBits = (names: readonly string[]): string => skills().toSkillBits(names);
export const fromSkillBits = (bits: string): string[] => skills().fromSkillBits(bits);
export const nextFreeBit = (): number => skills().nextFreeBit();
