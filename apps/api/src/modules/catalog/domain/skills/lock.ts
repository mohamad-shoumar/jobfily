import type { SkillEntry } from './skill-bits.js';
import { SKILL_BITS_WIDTH } from './skill-bits.js';

/** `skills.lock.json`: every skill name ever given a position, and that position. */
export type SkillLock = Readonly<Record<string, number>>;

/**
 * Every way the registry breaks "positions never move" against the lock, one line each, saying what
 * to do; empty when it holds. A locked skill must keep its bit (retire it, never delete it), no bit
 * may go to a second name, and a new skill must be added to the lock.
 */
export function checkLock(entries: readonly SkillEntry[], lock: SkillLock): string[] {
  const problems: string[] = [];
  const registry = new Map(entries.map((e) => [e.name, e]));
  const owners = new Map<number, string>();
  const taken = new Set<number>(entries.map((e) => e.bit));
  for (const bit of Object.values(lock)) taken.add(bit);
  let free = 0;
  while (taken.has(free)) free++;
  const next = free < SKILL_BITS_WIDTH ? `${free}` : 'none: widen skill_bits and re-tag';

  for (const [name, bit] of Object.entries(lock)) {
    const owner = owners.get(bit);
    if (owner !== undefined) {
      problems.push(
        `skills.lock.json gives bit ${bit} to both "${owner}" and "${name}": a position is never ` +
          `reused, give "${name}" the next free bit, ${next}`,
      );
    } else owners.set(bit, name);
    const e = registry.get(name);
    if (e === undefined) {
      problems.push(
        `"${name}" (bit ${bit}) was removed: never delete a skill, set "retired": true so bit ${bit} stays taken`,
      );
    } else if (e.bit !== bit) {
      problems.push(
        `"${name}" moved from bit ${bit} to bit ${e.bit}: positions are fixed forever, put it back ` +
          `at bit ${bit} (add new skills at the next free bit, ${next})`,
      );
    }
  }

  for (const e of entries) {
    if (Object.hasOwn(lock, e.name)) continue;
    const owner = owners.get(e.bit);
    if (owner !== undefined) {
      problems.push(
        `bit ${e.bit} belongs to "${owner}": a position is never reused, give "${e.name}" the next free bit, ${next}`,
      );
    } else {
      problems.push(
        `"${e.name}" (bit ${e.bit}) is not in skills.lock.json: add "${e.name}": ${e.bit} to it`,
      );
    }
  }
  return problems;
}
