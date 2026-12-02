/**
 * Skills as fixed bit positions (data rule 4). `jobs.skill_bits` and `filters.skill_bits` are
 * Postgres `bit(320)`; the shortlist score is `bit_count(job & user)`. A skill's `bit` never changes,
 * a new skill takes the next free position, and a removed skill is retired: its position stays taken
 * and counts for nobody. This file does no text matching; finding skills in a posting is the tagger's.
 */
export const SKILL_BITS_WIDTH = 320;

export interface SkillEntry {
  /** 0-319, fixed forever. Bit 0 is the first character of the bit string. */
  bit: number;
  /** Canonical, lower case: `postgresql`, `go`, `react native`, `c#`, `.net`, `node.js`. */
  name: string;
  /** Other spellings that mean this skill (`Postgres`, `Golang`); matched ignoring case. */
  aliases: readonly string[];
  /** True once removed: refused by `toSkillBits`, skipped by `fromSkillBits`, position never reused. */
  retired: boolean;
}

const key = (name: string): string => name.trim().toLowerCase();

function assertBits(bits: string): void {
  if (bits.length !== SKILL_BITS_WIDTH || !/^[01]*$/.test(bits)) {
    throw new Error(
      `skill bits must be ${SKILL_BITS_WIDTH} characters of 0 and 1, got ${bits.length} characters`,
    );
  }
}

/** Every problem with a registry, one line each; empty when it is well formed. */
export function validateRegistry(entries: readonly SkillEntry[]): string[] {
  const problems: string[] = [];
  const byBit = new Map<number, string>();
  const byKey = new Map<string, string>();
  const claim = (k: string, owner: string): void => {
    const holder = byKey.get(k);
    if (holder === undefined) byKey.set(k, owner);
    else problems.push(`"${k}" is used by "${holder}" and "${owner}"`);
  };
  for (const e of entries) {
    if (e.name === '') problems.push(`a skill at bit ${e.bit} has an empty name`);
    else if (e.name !== key(e.name)) {
      problems.push(`name "${e.name}" must be lower case with no outer spaces`);
    }
    if (!Number.isInteger(e.bit) || e.bit < 0 || e.bit >= SKILL_BITS_WIDTH) {
      problems.push(`"${e.name}" has bit ${e.bit}, outside 0-${SKILL_BITS_WIDTH - 1}`);
    }
    const holder = byBit.get(e.bit);
    if (holder === undefined) byBit.set(e.bit, e.name);
    else problems.push(`"${e.name}" has bit ${e.bit}, already held by "${holder}"`);
    claim(key(e.name), e.name);
    for (const alias of e.aliases) {
      if (key(alias) === '') problems.push(`"${e.name}" has an empty alias`);
      else claim(key(alias), e.name);
    }
  }
  return problems;
}

export interface Skills {
  /** The entry for a name or alias (retired ones too), ignoring case and outer spaces. */
  findSkill(name: string): SkillEntry | undefined;
  /** The position of an active skill; throws on an unknown or retired name. */
  nameToBit(name: string): number;
  /** A 320-character '0'/'1' string for Postgres `bit(320)`; throws on an unknown or retired name. */
  toSkillBits(names: readonly string[]): string;
  /** Canonical names of the active skills whose bit is set, in bit order. */
  fromSkillBits(bits: string): string[];
  /** The lowest position no skill holds (retired ones hold theirs); throws when all are taken. */
  nextFreeBit(): number;
}

export function createSkills(entries: readonly SkillEntry[]): Skills {
  const problems = validateRegistry(entries);
  if (problems.length > 0) {
    throw new Error(`skill registry is invalid:\n- ${problems.join('\n- ')}`);
  }
  const byKey = new Map<string, SkillEntry>();
  const byBit = new Map<number, SkillEntry>();
  for (const e of entries) {
    byBit.set(e.bit, e);
    byKey.set(e.name, e);
    for (const alias of e.aliases) byKey.set(key(alias), e);
  }

  const findSkill = (name: string): SkillEntry | undefined => byKey.get(key(name));

  const nameToBit = (name: string): number => {
    const e = findSkill(name);
    if (e === undefined) throw new Error(`unknown skill "${name}"`);
    if (e.retired) throw new Error(`skill "${name}" is retired`);
    return e.bit;
  };

  const toSkillBits = (names: readonly string[]): string => {
    const bits = new Array<string>(SKILL_BITS_WIDTH).fill('0');
    for (const name of names) bits[nameToBit(name)] = '1';
    return bits.join('');
  };

  const fromSkillBits = (bits: string): string[] => {
    assertBits(bits);
    const names: string[] = [];
    for (let bit = 0; bit < SKILL_BITS_WIDTH; bit++) {
      const e = byBit.get(bit);
      if (bits[bit] === '1' && e !== undefined && !e.retired) names.push(e.name);
    }
    return names;
  };

  const nextFreeBit = (): number => {
    for (let bit = 0; bit < SKILL_BITS_WIDTH; bit++) if (!byBit.has(bit)) return bit;
    throw new Error(
      `all ${SKILL_BITS_WIDTH} skill positions are taken: widen skill_bits and re-tag ` +
        '(a retired position is never reused)',
    );
  };

  return { findSkill, nameToBit, toSkillBits, fromSkillBits, nextFreeBit };
}

/** How many skills both bit strings have: one AND plus a bit count, the shortlist score. */
export function overlap(a: string, b: string): number {
  assertBits(a);
  assertBits(b);
  let count = 0;
  for (let bit = 0; bit < SKILL_BITS_WIDTH; bit++) if (a[bit] === '1' && b[bit] === '1') count++;
  return count;
}
