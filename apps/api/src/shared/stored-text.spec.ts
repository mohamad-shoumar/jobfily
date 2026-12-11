import { describe, expect, it } from 'vitest';
import { unstorableText } from './stored-text.js';

describe('unstorableText', () => {
  it('names each string holding a NUL or half a surrogate pair, by its path', () => {
    expect(
      unstorableText(
        {
          notes: 'a\u0000b',
          home: { city: 'Porto', region: '\ud800' },
          citizenships: ['PT', '\udc00x'],
        },
        'answers',
      ),
    ).toEqual(['answers.notes', 'answers.home.region', 'answers.citizenships.1']);
  });

  it('lets through ordinary text, whole emoji, numbers, booleans and nulls', () => {
    expect(
      unstorableText(
        {
          notes: 'S\u00e3o Paulo \u{1F600}',
          pay: { ask: 1, current: null },
          work: { onsite: true },
        },
        'answers',
      ),
    ).toEqual([]);
  });
});
