import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { greenhouseSource } from '../infrastructure/boards/greenhouse.js';
import { contentHash } from './content-hash.js';
import type { ParsedPosting } from './posting.js';

// A real posting: the recorded GitLab "AI Engineer" (Greenhouse, 2026-09), parsed by the real adapter.
function gitlabPosting(): ParsedPosting {
  const response = JSON.parse(
    readFileSync(
      new URL(
        '../infrastructure/boards/__fixtures__/greenhouse-gitlab-2026-09.json',
        import.meta.url,
      ),
      'utf8',
    ),
  );
  const [raw] = greenhouseSource.postingsFrom(response);
  return greenhouseSource.parse(raw, 'gitlab');
}

describe('contentHash: which changes make a posting "changed"', () => {
  const posting = gitlabPosting();
  const hash = contentHash(posting);

  it('the same posting read twice gets the same hash', () => {
    expect(contentHash(gitlabPosting())).toBe(hash);
  });

  it('is a versioned sha256, so a later change of the rules is visible in the stored value', () => {
    expect(hash).toMatch(/^v1:[0-9a-f]{64}$/);
  });

  it('a whitespace-only change in the description is not a change', () => {
    const spaced = posting.descriptionText.replaceAll(' ', '  ').replaceAll('\n', ' \n\n ');
    expect(spaced).not.toBe(posting.descriptionText);
    expect(contentHash({ ...posting, descriptionText: `  ${spaced}\n` })).toBe(hash);
  });

  it('a whitespace-only change in the title or location is not a change', () => {
    expect(
      contentHash({ ...posting, title: ' AI  Engineer ', locationText: 'Remote,  Bangalore' }),
    ).toBe(hash);
  });

  it('an edit to the description words is a change', () => {
    const edited = posting.descriptionText.replace('GitLab is', 'GitLab was');
    expect(edited).not.toBe(posting.descriptionText);
    expect(contentHash({ ...posting, descriptionText: edited })).not.toBe(hash);
  });

  it('a new title is a change', () => {
    expect(contentHash({ ...posting, title: 'Senior AI Engineer' })).not.toBe(hash);
  });

  it('a new location, or a location removed, is a change', () => {
    expect(contentHash({ ...posting, locationText: 'Remote, EMEA' })).not.toBe(hash);
    expect(contentHash({ ...posting, locationText: null })).not.toBe(hash);
  });

  it('a new link is a change: the stored url must follow it', () => {
    expect(
      contentHash({ ...posting, url: 'https://boards.greenhouse.io/gitlab/jobs/8556658002' }),
    ).not.toBe(hash);
  });

  it('a new posted date, or a date removed, is a change', () => {
    expect(contentHash({ ...posting, postedAt: new Date('2026-06-01T00:00:00Z') })).not.toBe(hash);
    expect(contentHash({ ...posting, postedAt: null })).not.toBe(hash);
  });

  it('board hints do not count: they are not evidence and are not stored', () => {
    expect(
      contentHash({
        ...posting,
        hints: { ...posting.hints, department: 'Engineering', remote: true, countries: ['IN'] },
      }),
    ).toBe(hash);
  });

  it('a field boundary cannot be moved without changing the hash', () => {
    // "AI Engineer" + "Remote, Bangalore" must not equal "AI" + "Engineer Remote, Bangalore".
    expect(
      contentHash({ ...posting, title: 'AI', locationText: 'Engineer Remote, Bangalore' }),
    ).not.toBe(hash);
  });
});
