import { describe, expect, it } from 'vitest';
import { MAX_EMAIL_LENGTH, normalizeEmail } from './email.js';

describe('normalizeEmail: one address is one account', () => {
  it('trims and lower-cases, so "Ada@Example.com " and "ada@example.com" are one user', () => {
    expect(normalizeEmail('  Ada@Example.COM ')).toBe('ada@example.com');
  });

  it('keeps dots and plus tags: they may be different mailboxes on another provider', () => {
    expect(normalizeEmail('ada.l+jobs@example.com')).toBe('ada.l+jobs@example.com');
  });

  it.each([
    ['empty', ''],
    ['spaces only', '   '],
    ['no @', 'ada.example.com'],
    ['two @', 'ada@lovelace@example.com'],
    ['nothing before @', '@example.com'],
    ['nothing after @', 'ada@'],
    ['no dot in the domain', 'ada@localhost'],
    ['a dot at the end of the domain', 'ada@example.'],
    ['a space inside', 'ada lovelace@example.com'],
    ['a line break (header injection)', 'ada@example.com\nBcc: x@example.com'],
    ['angle brackets', '<ada@example.com>'],
    ['a comma (two addresses)', 'ada@example.com,eve@example.com'],
    ['a semicolon (two addresses)', 'ada@example.com;eve@example.com'],
    ['a quote', '"ada"@example.com'],
    ['a NUL, which the database cannot store', 'a\u0000da@example.com'],
    ['a control character in the domain', 'ada@exa\u0001mple.com'],
  ])('refuses %s', (_case, input) => {
    expect(normalizeEmail(input)).toBeNull();
  });

  it(`refuses an address longer than ${MAX_EMAIL_LENGTH} characters and keeps one that long`, () => {
    const domain = '@example.com';
    const fits = 'a'.repeat(MAX_EMAIL_LENGTH - domain.length) + domain;
    expect(normalizeEmail(fits)).toBe(fits);
    expect(normalizeEmail(`a${fits}`)).toBeNull();
  });

  it('counts the length after trimming, so surrounding spaces do not push a valid address out', () => {
    const domain = '@example.com';
    const fits = 'a'.repeat(MAX_EMAIL_LENGTH - domain.length) + domain;
    expect(normalizeEmail(`  ${fits}  `)).toBe(fits);
  });

  it('refuses a value that is not a string (a JSON body can hold anything)', () => {
    expect(normalizeEmail(42 as unknown as string)).toBeNull();
  });
});
