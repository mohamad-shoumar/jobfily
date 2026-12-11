import { describe, expect, it } from 'vitest';
import type { Answer, Field } from './types';
import { agrees } from './read-back';

const field = (meaning: Field['meaning'] = null) => ({ meaning }) as Field;
const text = (value: string): Answer => ({ kind: 'text', text: value });
const pick = (...options: string[]): Answer => ({ kind: 'options', options });

describe('what a field shows is the answer that was meant', () => {
  it.each([
    [text('Sam Example'), ['Sam Example'], true],
    [text('https://example.com/sam'), ['example.com/sam'], true],
    [text('65000'), ['65,000'], true],
    [text('Sam Example'), ['Sam'], false],
    [text('Sam Example'), [], false],
    [pick('United Kingdom'), ['United Kingdom +44'], true],
    [pick('No'), ['None of these'], false],
    [pick('No'), ['Yes'], false],
    [pick('A', 'B'), ['A'], false],
    [pick('C++'), ['C#'], false],
    [{ kind: 'checked', checked: true }, [], false],
    [{ kind: 'checked', checked: false }, [], true],
  ] as [Answer, string[], boolean][])('%j shown as %j: %s', (answer, shown, same) => {
    expect(agrees(answer, field(), shown)).toBe(same);
  });

  it('a phone box may drop the code, and a place list spell it its own way', () => {
    expect(agrees(text('+44 7700 900123'), field('phone'), ['7700 900123'])).toBe(true);
    const place = { city: 'London', region: null, country: 'GB' };
    const answer: Answer = { kind: 'text', text: 'London, United Kingdom', place };
    expect(agrees(answer, field(), ['London, England, UK'])).toBe(true);
    expect(agrees(answer, field(), [])).toBe(false);
  });
});
