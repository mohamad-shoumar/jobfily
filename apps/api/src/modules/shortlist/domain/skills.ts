import { findSkill } from '../../catalog/domain/skills/index.js';

/**
 * Your skills as the registry names them: a name or alias in any case reads as its canonical name
 * (data rule 4: each has a fixed bit). Names it does not know, or has retired, are `unknown`, for
 * the caller to refuse by name: a silent drop would hide why the ranking ignores them.
 */
export function resolveSkills(names: readonly string[]): { known: string[]; unknown: string[] } {
  const known = new Set<string>();
  const unknown: string[] = [];
  for (const name of names) {
    const entry = findSkill(name);
    if (entry === undefined || entry.retired) unknown.push(name);
    else known.add(entry.name);
  }
  return { known: [...known], unknown };
}
