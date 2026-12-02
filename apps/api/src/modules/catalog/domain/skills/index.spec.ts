import { describe, expect, it } from 'vitest';
import {
  findSkill,
  fromSkillBits,
  nameToBit,
  nextFreeBit,
  overlap,
  SKILLS,
  toSkillBits,
} from './index.js';
import { checkLock } from './lock.js';
import lock from './skills.lock.json' with { type: 'json' };

const active = SKILLS.filter((s) => !s.retired);

describe('the committed skill registry', () => {
  it('matches skills.lock.json: no skill moved, was deleted, or took another skill’s bit', () => {
    const problems = checkLock(SKILLS, lock);
    // Each line says what to do; new skills go at the next free bit, never into an old one.
    expect(problems, problems.join('\n')).toEqual([]);
  });

  it('holds about 200 skills in one unbroken run from bit 0, with spare positions at the end', () => {
    expect(SKILLS.length).toBeGreaterThanOrEqual(200);
    expect(SKILLS.map((s) => s.bit)).toEqual(SKILLS.map((_, i) => i));
    expect(nextFreeBit()).toBe(SKILLS.length);
    expect(nextFreeBit()).toBeLessThan(320);
  });

  it('keeps the 80 skills of the speed study at their study positions', () => {
    // From the speed study's data builder (not in the repo): SKILLS[i] is bit i.
    expect(nameToBit('python')).toBe(0);
    expect(nameToBit('go')).toBe(8);
    expect(nameToBit('c#')).toBe(11);
    expect(nameToBit('.net')).toBe(12);
    expect(nameToBit('node.js')).toBe(19);
    expect(nameToBit('react native')).toBe(30);
    expect(nameToBit('postgresql')).toBe(31);
    expect(nameToBit('clojure')).toBe(79);
  });

  it('reads the skill string of the measured shortlist query with bit 0 as the first character', () => {
    // The literal in the speed study's worst-case query (bit_count(skill_bits & B'...')).
    const measured =
      '11000000000000000000000000000001000000000000100001000001' + '0'.repeat(320 - 56);
    expect(fromSkillBits(measured)).toEqual([
      'python',
      'django',
      'postgresql',
      'aws',
      'terraform',
      'nosql',
    ]);
    expect(toSkillBits(['Python', 'Django', 'Postgres', 'AWS', 'Terraform', 'NoSQL'])).toBe(
      measured,
    );
  });

  it('round-trips every skill alone and all together', () => {
    for (const s of active) {
      expect(fromSkillBits(toSkillBits([s.name]))).toEqual([s.name]);
      for (const alias of s.aliases) expect(nameToBit(alias)).toBe(s.bit);
    }
    expect(fromSkillBits(toSkillBits(active.map((s) => s.name)))).toEqual(
      active.map((s) => s.name),
    );
  });

  it('scores overlap on known sets', () => {
    const job = toSkillBits(['python', 'django', 'postgresql', 'aws', 'docker']);
    const user = toSkillBits(['Golang', 'Postgres', 'AWS', 'Docker', 'react']);
    expect(overlap(job, user)).toBe(3);
  });

  it('findSkill returns the committed entry for a name or alias, and nothing for an unknown one', () => {
    expect(findSkill('Golang')).toEqual({
      bit: 8,
      name: 'go',
      aliases: ['Golang'],
      retired: false,
    });
    expect(findSkill('not a skill')).toBeUndefined();
  });

  it('knows the common aliases', () => {
    expect(nameToBit('Golang')).toBe(nameToBit('go'));
    expect(nameToBit('Postgres')).toBe(nameToBit('postgresql'));
    expect(nameToBit('K8s')).toBe(nameToBit('kubernetes'));
    expect(nameToBit('Spring Boot')).toBe(nameToBit('spring'));
  });
});
