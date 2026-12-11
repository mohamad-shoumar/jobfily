import { describe, expect, it } from 'vitest';
import { MAX_RESUME_TEXT, resumeText } from './resume-text.js';

describe('the text of a CV', () => {
  it('keeps one line per line of the page, without the spaces around it or more than one blank line', () => {
    expect(
      resumeText({ text: 'Sam Example  \n\n\n\n  Developer \r\nPorto\n\n', pages: 1, cut: false }),
    ).toEqual({ text: 'Sam Example\n\nDeveloper\nPorto', pages: 1, truncated: false });
  });

  it('drops control characters and broken half characters, and keeps accents and emoji', () => {
    expect(
      resumeText({ text: 'José\u0000 \u0007\ud800x \u{1F600}', pages: 1, cut: false }),
    ).toMatchObject({ text: 'José �x \u{1F600}' });
  });

  it('a page with no text (a scan) is unreadable, not an empty CV', () => {
    expect(resumeText({ text: ' \n\u0000\n ', pages: 1, cut: false })).toBe('unreadable');
  });

  it('is cut at the limit, and says so; text at the limit is whole', () => {
    const at = resumeText({ text: 'a'.repeat(MAX_RESUME_TEXT), pages: 1, cut: false });
    expect(at).toMatchObject({ truncated: false });
    const over = resumeText({ text: 'a'.repeat(MAX_RESUME_TEXT + 1), pages: 1, cut: false });
    expect(over).toEqual({ text: 'a'.repeat(MAX_RESUME_TEXT), pages: 1, truncated: true });
  });

  it('never cuts an emoji in half', () => {
    const text = `${'a'.repeat(MAX_RESUME_TEXT - 1)}\u{1F600}`;
    expect(resumeText({ text, pages: 1, cut: false })).toEqual({
      text: 'a'.repeat(MAX_RESUME_TEXT - 1),
      pages: 1,
      truncated: true,
    });
  });

  it('pages left unread make it truncated', () => {
    expect(resumeText({ text: 'Sam', pages: 40, cut: true })).toEqual({
      text: 'Sam',
      pages: 40,
      truncated: true,
    });
  });
});
