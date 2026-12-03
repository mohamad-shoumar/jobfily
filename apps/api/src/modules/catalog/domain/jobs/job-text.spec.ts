import { describe, expect, it } from 'vitest';
import iosPosting from '../tagger/__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import { EXCERPT_MAX_CHARS, excerptOf, jobText } from './job-text.js';

// The description is the trimmed real Ashby proto-town "iOS Developer" posting (2026-11-28 bulk fetch).
const ios = {
  title: iosPosting.title,
  locationText: iosPosting.locationText,
  descriptionText: iosPosting.descriptionText,
};

const chars = (text: string): number => Array.from(text).length;

describe('excerptOf: the 280-character excerpt a job list shows', () => {
  it('a long description is cut at a word boundary, ends with an ellipsis and fits in 280 characters', () => {
    const excerpt = excerptOf(ios.descriptionText)!;
    expect(chars(excerpt)).toBeLessThanOrEqual(EXCERPT_MAX_CHARS);
    expect(excerpt.endsWith('…')).toBe(true);
    const kept = excerpt.slice(0, -1);
    // Every word kept is whole: the text goes on with a space right after it.
    const flat = ios.descriptionText.replace(/\s+/g, ' ');
    expect(flat.startsWith(kept)).toBe(true);
    expect(flat[kept.length]).toBe(' ');
    expect(chars(excerpt)).toBeGreaterThan(EXCERPT_MAX_CHARS - 40);
  });

  it('newlines and runs of spaces read as one space', () => {
    expect(excerptOf('iOS Developer (Part-Time / Contract)\nWe are   building\t\ta photo app')).toBe(
      'iOS Developer (Part-Time / Contract) We are building a photo app',
    );
  });

  it('a description of exactly 280 characters is kept whole, with no ellipsis', () => {
    const text = 'a'.repeat(EXCERPT_MAX_CHARS);
    expect(excerptOf(text)).toBe(text);
  });

  it('281 characters is cut', () => {
    const text = `${'word '.repeat(56)}x`; // 281 characters
    expect(text.length).toBe(EXCERPT_MAX_CHARS + 1);
    const excerpt = excerptOf(text)!;
    expect(excerpt.endsWith('…')).toBe(true);
    expect(chars(excerpt)).toBeLessThanOrEqual(EXCERPT_MAX_CHARS);
  });

  it('one long word with no space to cut at is cut inside the word, still within 280 characters', () => {
    const excerpt = excerptOf('x'.repeat(1000))!;
    expect(excerpt).toBe(`${'x'.repeat(EXCERPT_MAX_CHARS - 1)}…`);
  });

  it('counts characters, not UTF-16 units, as Postgres char_length does', () => {
    const text = '🚀'.repeat(EXCERPT_MAX_CHARS); // 280 characters, 560 UTF-16 units
    expect(excerptOf(text)).toBe(text);
    const cut = excerptOf('🚀'.repeat(EXCERPT_MAX_CHARS + 5))!;
    expect(chars(cut)).toBe(EXCERPT_MAX_CHARS);
    expect(cut.endsWith('🚀…')).toBe(true);
  });

  it('an empty or blank description has no excerpt', () => {
    expect(excerptOf('')).toBeNull();
    expect(excerptOf(' \n\t ')).toBeNull();
  });
});

describe('jobText: what a job keeps of the posting text in hand', () => {
  it("keeps the posting's own title, its whole description and the excerpt", () => {
    expect(jobText(ios)).toEqual({
      title: 'iOS Developer',
      description: ios.descriptionText,
      excerpt: excerptOf(ios.descriptionText),
    });
  });

  it('a posting with a blank description gives no description and no excerpt', () => {
    expect(jobText({ ...ios, descriptionText: '  ' })).toEqual({
      title: 'iOS Developer',
      description: null,
      excerpt: null,
    });
  });
});
