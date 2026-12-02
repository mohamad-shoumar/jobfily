import { describe, expect, it } from 'vitest';
import { checkLock } from './lock.js';
import type { SkillEntry } from './skill-bits.js';

const skill = (bit: number, name: string, retired = false): SkillEntry => ({
  bit,
  name,
  aliases: [],
  retired,
});

const REGISTRY = [skill(0, 'python'), skill(1, 'go'), skill(2, 'rust'), skill(3, 'java')];
const LOCK = { python: 0, go: 1, rust: 2, java: 3 };

describe('checkLock: skill positions never move (data rule 4)', () => {
  it('passes when the registry matches the lock', () => {
    expect(checkLock(REGISTRY, LOCK)).toEqual([]);
  });

  it('passes when a skill is retired in place', () => {
    const registry = [skill(0, 'python'), skill(1, 'go', true), skill(2, 'rust'), skill(3, 'java')];
    expect(checkLock(registry, LOCK)).toEqual([]);
  });

  it('passes when a new skill takes the next free bit and is added to the lock', () => {
    expect(checkLock([...REGISTRY, skill(4, 'zig')], { ...LOCK, zig: 4 })).toEqual([]);
  });

  it('fails when a locked skill moved to another bit', () => {
    const registry = [skill(0, 'python'), skill(1, 'go'), skill(2, 'rust'), skill(7, 'java')];
    expect(checkLock(registry, LOCK)).toEqual([
      '"java" moved from bit 3 to bit 7: positions are fixed forever, put it back at bit 3 ' +
        '(add new skills at the next free bit, 4)',
    ]);
  });

  it('fails when a skill is deleted and the ones after it shift down a position', () => {
    const shifted = [skill(0, 'python'), skill(1, 'rust'), skill(2, 'java')];
    expect(checkLock(shifted, LOCK)).toEqual([
      '"go" (bit 1) was removed: never delete a skill, set "retired": true so bit 1 stays taken',
      '"rust" moved from bit 2 to bit 1: positions are fixed forever, put it back at bit 2 ' +
        '(add new skills at the next free bit, 4)',
      '"java" moved from bit 3 to bit 2: positions are fixed forever, put it back at bit 3 ' +
        '(add new skills at the next free bit, 4)',
    ]);
  });

  it('fails when a retired skill’s bit is given to another name', () => {
    const registry = [...REGISTRY.filter((s) => s.name !== 'go'), skill(1, 'go', true)];
    const reused = [...registry, skill(1, 'zig')];
    expect(checkLock(reused, LOCK)).toEqual([
      'bit 1 belongs to "go": a position is never reused, give "zig" the next free bit, 4',
    ]);
  });

  it('fails when the lock itself gives one bit to two names', () => {
    const registry = [...REGISTRY.filter((s) => s.name !== 'go'), skill(1, 'go', true)];
    const reused = [...registry, skill(1, 'zig')];
    expect(checkLock(reused, { ...LOCK, zig: 1 })).toEqual([
      'skills.lock.json gives bit 1 to both "go" and "zig": a position is never reused, ' +
        'give "zig" the next free bit, 4',
    ]);
  });

  it('fails when a removed skill’s bit is taken by a new name not yet in the lock', () => {
    const registry = [skill(0, 'python'), skill(1, 'zig'), skill(2, 'rust'), skill(3, 'java')];
    expect(checkLock(registry, LOCK)).toEqual([
      '"go" (bit 1) was removed: never delete a skill, set "retired": true so bit 1 stays taken',
      'bit 1 belongs to "go": a position is never reused, give "zig" the next free bit, 4',
    ]);
  });

  it('fails when a new skill is missing from the lock, naming the line to add', () => {
    expect(checkLock([...REGISTRY, skill(4, 'zig')], LOCK)).toEqual([
      '"zig" (bit 4) is not in skills.lock.json: add "zig": 4 to it',
    ]);
  });

  it('names the lowest free bit the lock leaves, past a gap', () => {
    const registry = [skill(0, 'python'), skill(2, 'rust', true), skill(5, 'java')];
    expect(checkLock(registry, { python: 0, rust: 2, java: 3 })).toEqual([
      '"java" moved from bit 3 to bit 5: positions are fixed forever, put it back at bit 3 ' +
        '(add new skills at the next free bit, 1)',
    ]);
  });

  it('counts a new registry skill’s bit as taken when naming the next free bit', () => {
    const registry = [skill(0, 'python'), skill(1, 'zig'), skill(3, 'go')];
    expect(checkLock(registry, { python: 0, go: 2 })).toEqual([
      '"go" moved from bit 2 to bit 3: positions are fixed forever, put it back at bit 2 ' +
        '(add new skills at the next free bit, 4)',
      '"zig" (bit 1) is not in skills.lock.json: add "zig": 1 to it',
    ]);
  });

  it('says to widen and re-tag when no position is left for a new skill', () => {
    const registry = Array.from({ length: 320 }, (_, i) => skill(i, `s${i}`));
    const lock = Object.fromEntries(registry.map((s) => [s.name, s.bit]));
    const swapped = registry.map((s) => (s.bit < 2 ? { ...s, bit: 1 - s.bit } : s));
    expect(checkLock(swapped, lock)).toEqual([
      '"s0" moved from bit 0 to bit 1: positions are fixed forever, put it back at bit 0 ' +
        '(add new skills at the next free bit, none: widen skill_bits and re-tag)',
      '"s1" moved from bit 1 to bit 0: positions are fixed forever, put it back at bit 1 ' +
        '(add new skills at the next free bit, none: widen skill_bits and re-tag)',
    ]);
  });
});
