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
    [pick('>5 years'), ['<5 years'], false],
    [pick('>5 years'), ['>5 years'], true],
    [pick('€100,000'), ['$100,000'], false],
    [{ kind: 'checked', checked: true }, [], false],
    [{ kind: 'checked', checked: false }, [], true],
  ] as [Answer, string[], boolean][])('%j shown as %j: %s', (answer, shown, same) => {
    expect(agrees(answer, field(), shown)).toBe(same);
  });

  it.each([
    ['+44 7700 900123', '7700 900123', true],
    ['+44 7700 900123', '07700 900123', true],
    ['+44 7700 900123', '+44 (0) 7700 900123', true],
    ['+44 7700 900123', '0044 7700 900123', true],
    ['+351 910 000 000', '910000000', true],
    ['+1 (555) 010-0199', '555-010-0199', true],
    // What a box made for American numbers makes of others.
    ['+351 910 000 000', '(351) 910-0000', false],
    ['+351 910 000 000', '(191) 000-0000', false],
    ['+44 7700 900123', '(447) 700-9001', false],
    ['+44 7700 900123', '+44', false],
  ])('the phone number %s shown as %s: %s', (number, shown, same) => {
    expect(agrees(text(number), field('phone'), [shown])).toBe(same);
  });

  it('a place list may spell the place its own way', () => {
    const place = { city: 'London', region: null, country: 'GB' };
    const answer: Answer = { kind: 'text', text: 'London, United Kingdom', place };
    expect(agrees(answer, field(), ['London, England, UK'])).toBe(true);
    expect(agrees(answer, field(), [])).toBe(false);
  });
});
