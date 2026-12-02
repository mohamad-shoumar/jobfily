import { describe, expect, it } from 'vitest';
import posting from './__fixtures__/ios-developer-proto-town.json' with { type: 'json' };
import { firstRead, fullReadAfterTitle } from './routing.js';
import { tagPosting } from './tag-posting.js';

// Real titles: the iOS posting (Ashby, proto-town) and an insurance sales posting from the tune set
// (Lever, aogarciaagency: "Remote - Policy Enrollment Representative").
const ios = tagPosting({
  title: posting.title,
  locationText: posting.locationText,
  descriptionText: posting.descriptionText,
});
const sales = tagPosting({
  title: 'Remote - Policy Enrollment Representative',
  locationText: 'New Iberia, Louisiana',
  descriptionText: 'This is a remote financial-services seat.',
});

describe('routing: which postings get a full model read', () => {
  it('a posting the code rules call a developer job goes straight to a full read', () => {
    expect(firstRead(ios)).toBe('full_read');
  });

  it('a posting the code rules call not_developer gets the title check first', () => {
    expect(firstRead(sales)).toBe('title_check');
  });

  it('after the title check, only a clear "not a developer job" skips the full read', () => {
    expect(fullReadAfterTitle('developer')).toBe(true);
    expect(fullReadAfterTitle('unsure')).toBe(true);
    expect(fullReadAfterTitle('not_developer')).toBe(false);
  });
});
