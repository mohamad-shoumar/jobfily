import { describe, expect, it } from 'vitest';
import { TEXT_LIMITS, untrusted } from './untrusted-text.js';

describe("an employer's text handed to an assistant", () => {
  it('is kept as it is when short, with its line breaks and tabs', () => {
    expect(untrusted('Build APIs in Go.\n\n- Postgres\tKafka', 100)).toEqual({
      text: 'Build APIs in Go.\n\n- Postgres\tKafka',
      truncated: false,
    });
  });

  it('is cut at the limit and says so', () => {
    expect(untrusted('abcdefghij', 4)).toEqual({ text: 'abcd', truncated: true });
    expect(untrusted('abcd', 4)).toEqual({ text: 'abcd', truncated: false });
  });

  it('never cuts a character in half (an emoji is two UTF-16 units)', () => {
    expect(untrusted('ab😀cd', 3)).toEqual({ text: 'ab', truncated: true });
    expect(untrusted('ab😀cd', 4)).toEqual({ text: 'ab😀', truncated: true });
  });

  it('drops control characters other than line breaks and tabs', () => {
    expect(untrusted('a\u0000b\u001bc\u007fd\r\ne', 100)).toEqual({
      text: 'abcd\r\ne',
      truncated: false,
    });
  });

  it('no text stays no text', () => {
    expect(untrusted(null, 10)).toEqual({ text: null, truncated: false });
  });

  it('the limits: a description 20,000 characters, a title 300, a quote 500, an excerpt 1,000', () => {
    expect(TEXT_LIMITS).toEqual({ description: 20_000, title: 300, quote: 500, excerpt: 1_000 });
  });
});
