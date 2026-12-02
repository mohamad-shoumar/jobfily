import { describe, expect, it } from 'vitest';
import { createSkills, overlap, SKILL_BITS_WIDTH, validateRegistry } from './skill-bits.js';
import type { SkillEntry } from './skill-bits.js';

const skill = (bit: number, name: string, aliases: string[] = [], retired = false): SkillEntry => ({
  bit,
  name,
  aliases,
  retired,
});

/** A small registry: bit 2 is retired (its position stays taken), bit 4 is free. */
const SMALL = [
  skill(0, 'python'),
  skill(1, 'postgresql', ['Postgres']),
  skill(2, 'coffeescript', [], true),
  skill(3, 'go', ['Golang']),
];

/** Built inside each test, not while the file loads, so mutation testing can tell which test ran it. */
const small = () => createSkills(SMALL);
const toSkillBits = (names: string[]) => small().toSkillBits(names);
const fromSkillBits = (bits: string) => small().fromSkillBits(bits);
const nameToBit = (name: string) => small().nameToBit(name);
const findSkill = (name: string) => small().findSkill(name);

const bitsWith = (...ones: number[]): string =>
  Array.from({ length: SKILL_BITS_WIDTH }, (_, i) => (ones.includes(i) ? '1' : '0')).join('');

describe('toSkillBits', () => {
  it('writes a 320-character string of 0 and 1, the shape of Postgres bit(320)', () => {
    const bits = toSkillBits(['python']);
    expect(bits).toHaveLength(320);
    expect(bits).toMatch(/^[01]{320}$/);
  });

  it('puts bit 0 in the first character and bit 3 in the fourth', () => {
    expect(toSkillBits(['python'])).toBe(bitsWith(0));
    expect(toSkillBits(['go'])).toBe(bitsWith(3));
  });

  it('writes all zeros for no skills', () => {
    expect(toSkillBits([])).toBe('0'.repeat(320));
  });

  it('accepts an alias in any case and sets the canonical skill bit', () => {
    expect(toSkillBits(['Postgres', 'GOLANG', '  python  '])).toBe(bitsWith(0, 1, 3));
  });

  it('sets a skill named twice once', () => {
    expect(toSkillBits(['go', 'Golang'])).toBe(bitsWith(3));
  });

  it('refuses an unknown skill by name, so a typo never becomes an empty bit', () => {
    expect(() => toSkillBits(['python', 'cobol'])).toThrow('unknown skill "cobol"');
  });

  it('refuses a retired skill, whose position counts for nobody', () => {
    expect(() => toSkillBits(['coffeescript'])).toThrow('skill "coffeescript" is retired');
  });
});

describe('nameToBit and findSkill', () => {
  it('finds a skill by its name or any alias, ignoring case and outer spaces', () => {
    expect(nameToBit('postgresql')).toBe(1);
    expect(nameToBit('Postgres')).toBe(1);
    expect(nameToBit(' POSTGRES ')).toBe(1);
    expect(nameToBit('python')).toBe(0);
  });

  it('matches whole names only, never part of one', () => {
    expect(findSkill('postgre')).toBeUndefined();
    expect(findSkill('pythons')).toBeUndefined();
  });

  it('findSkill returns a retired entry so callers can tell retired from unknown', () => {
    expect(findSkill('coffeescript')).toEqual(skill(2, 'coffeescript', [], true));
    expect(findSkill('nope')).toBeUndefined();
  });

  it('nameToBit refuses unknown and retired names', () => {
    expect(() => nameToBit('nope')).toThrow('unknown skill "nope"');
    expect(() => nameToBit('coffeescript')).toThrow('skill "coffeescript" is retired');
  });
});

describe('fromSkillBits', () => {
  it('reads back canonical names in bit order', () => {
    expect(fromSkillBits(bitsWith(3, 0, 1))).toEqual(['python', 'postgresql', 'go']);
  });

  it('round-trips through toSkillBits', () => {
    expect(fromSkillBits(toSkillBits(['Golang', 'python']))).toEqual(['python', 'go']);
  });

  it('skips a retired bit still set on a stored row (it is cleared at the next re-tag)', () => {
    expect(fromSkillBits(bitsWith(0, 2))).toEqual(['python']);
  });

  it('skips a set bit no skill holds', () => {
    expect(fromSkillBits(bitsWith(4, 319))).toEqual([]);
  });

  it('reads the last position, bit 319', () => {
    const { fromSkillBits: read } = createSkills([skill(319, 'last')]);
    expect(read(bitsWith(319))).toEqual(['last']);
  });

  it('refuses a string of the wrong length', () => {
    expect(() => fromSkillBits('1'.repeat(319))).toThrow(
      'skill bits must be 320 characters of 0 and 1, got 319 characters',
    );
    expect(() => fromSkillBits('1'.repeat(321))).toThrow('got 321 characters');
  });

  it('refuses characters other than 0 and 1', () => {
    expect(() => fromSkillBits('2' + '0'.repeat(319))).toThrow('320 characters of 0 and 1');
    expect(() => fromSkillBits('0'.repeat(319) + 'x')).toThrow('320 characters of 0 and 1');
  });
});

describe('overlap', () => {
  it('counts the skills both sides have (the shortlist score)', () => {
    expect(overlap(bitsWith(0, 1, 5, 319), bitsWith(1, 5, 7, 319))).toBe(3);
  });

  it('is 0 when nothing is shared and the full count when one side is all ones', () => {
    expect(overlap(bitsWith(0, 1), bitsWith(2, 3))).toBe(0);
    expect(overlap(bitsWith(0, 1, 2), '1'.repeat(320))).toBe(3);
    expect(overlap('1'.repeat(320), '1'.repeat(320))).toBe(320);
    expect(overlap('0'.repeat(320), '0'.repeat(320))).toBe(0);
  });

  it('counts bit 0 and bit 319, the two ends', () => {
    expect(overlap(bitsWith(0), bitsWith(0))).toBe(1);
    expect(overlap(bitsWith(319), bitsWith(319))).toBe(1);
  });

  it('refuses either side when it is not a 320-bit string', () => {
    expect(() => overlap('1', bitsWith(0))).toThrow('320 characters of 0 and 1');
    expect(() => overlap(bitsWith(0), '1')).toThrow('320 characters of 0 and 1');
  });
});

describe('nextFreeBit', () => {
  it('is the lowest position no skill holds; a retired skill still holds its position', () => {
    expect(small().nextFreeBit()).toBe(4);
    expect(
      createSkills([skill(0, 'a'), skill(1, 'b', [], true), skill(3, 'c')]).nextFreeBit(),
    ).toBe(2);
  });

  it('is 0 for an empty registry and 319 when only the last position is left', () => {
    expect(createSkills([]).nextFreeBit()).toBe(0);
    const almostFull = Array.from({ length: 319 }, (_, i) => skill(i, `s${i}`));
    expect(createSkills(almostFull).nextFreeBit()).toBe(319);
  });

  it('a full registry says to widen skill_bits and re-tag, never to reuse a position', () => {
    const full = Array.from({ length: 320 }, (_, i) => skill(i, `s${i}`, [], i % 2 === 0));
    expect(() => createSkills(full).nextFreeBit()).toThrow(
      'all 320 skill positions are taken: widen skill_bits and re-tag (a retired position is never reused)',
    );
  });
});

describe('validateRegistry', () => {
  it('accepts a well-formed registry', () => {
    expect(validateRegistry(SMALL)).toEqual([]);
  });

  it('refuses a position outside 0-319 or not a whole number', () => {
    expect(validateRegistry([skill(-1, 'a')])).toEqual(['"a" has bit -1, outside 0-319']);
    expect(validateRegistry([skill(320, 'a')])).toEqual(['"a" has bit 320, outside 0-319']);
    expect(validateRegistry([skill(1.5, 'a')])).toEqual(['"a" has bit 1.5, outside 0-319']);
    expect(validateRegistry([skill(0, 'a'), skill(319, 'b')])).toEqual([]);
  });

  it('refuses two skills on one position', () => {
    expect(validateRegistry([skill(0, 'a'), skill(0, 'b', [], true)])).toEqual([
      '"b" has bit 0, already held by "a"',
    ]);
  });

  it('refuses a name that is not lower case and trimmed, or empty', () => {
    expect(validateRegistry([skill(0, 'Python')])).toEqual([
      'name "Python" must be lower case with no outer spaces',
    ]);
    expect(validateRegistry([skill(0, ' go')])).toEqual([
      'name " go" must be lower case with no outer spaces',
    ]);
    expect(validateRegistry([skill(0, '')])).toEqual(['a skill at bit 0 has an empty name']);
  });

  it('refuses a name or alias used twice, so a lookup has one answer', () => {
    expect(validateRegistry([skill(0, 'go'), skill(1, 'go')])).toEqual([
      '"go" is used by "go" and "go"',
    ]);
    expect(validateRegistry([skill(0, 'go', ['Golang']), skill(1, 'golang')])).toEqual([
      '"golang" is used by "go" and "golang"',
    ]);
    expect(validateRegistry([skill(0, 'a', ['X']), skill(1, 'b', ['x'])])).toEqual([
      '"x" is used by "a" and "b"',
    ]);
  });

  it('refuses an empty alias', () => {
    expect(validateRegistry([skill(0, 'a', [' '])])).toEqual(['"a" has an empty alias']);
  });

  it('createSkills refuses a broken registry and lists every problem', () => {
    expect(() => createSkills([skill(0, 'A'), skill(0, 'b')])).toThrow(
      'skill registry is invalid:\n- name "A" must be lower case with no outer spaces\n- "b" has bit 0, already held by "A"',
    );
  });
});
