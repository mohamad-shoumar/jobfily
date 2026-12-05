import { describe, expect, it } from 'vitest';
import { MAX_COMPANY_CHARS, companyKey } from './company.js';
import { dedupKey } from './dedup-key.js';
import { MAX_LOCATION_CHARS, placeKey, placeMentions, placeNames, placeTowns } from './place.js';
import { openingPlaces } from './place-ties.js';
import { requisitionIds } from './requisition.js';
import { openingPrint } from './same-opening.js';
import { MAX_SKETCH_CHARS, textSketch } from './text-sketch.js';
import { MAX_TITLE_CHARS, titleKey } from './title.js';

// Titles, company names and location texts are written by third parties and keyed in the worker,
// so a crafted posting must not stall it (review finding 7, which measured 2-8 s each at 80 KB).
// No real posting looks like these inputs: they are made up, the shapes that make a backtracking
// regex or a word-by-word loop go quadratic. The limits are generous so a slow CI runner passes.

/** How long one call takes, in ms: the fastest of three runs, so a garbage-collection pause is not counted. */
function msFor(run: () => unknown): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const start = performance.now();
    run();
    best = Math.min(best, performance.now() - start);
  }
  return best;
}

/** A string of `length` chars made by repeating `unit`. */
const fill = (unit: string, length: number) =>
  unit.repeat(Math.ceil(length / unit.length)).slice(0, length);

const KB80 = 80_000;

describe('dedup keys on hostile input', () => {
  it('a title of "job" and 80k spaces is keyed in well under 100 ms', () => {
    expect(msFor(() => titleKey(`job${' '.repeat(KB80)}`, null))).toBeLessThan(100);
  });

  it('a company name of 80k "(" is keyed in well under 100 ms', () => {
    expect(msFor(() => companyKey('('.repeat(KB80)))).toBeLessThan(100);
  });

  it.each([
    ['a long run of spaces', `a${' '.repeat(KB80)}x`],
    ['spaces and newlines', fill(' \n', KB80)],
    ['one state code after another', fill('ca ', KB80)],
    ['one country code after another', fill('uk ', KB80)],
    ['one state name after another', fill('new york ', KB80)],
    ['one town after another', fill('london ', KB80)],
  ])('a location text of %s (80 KB) is keyed in well under 100 ms', (_name, text) => {
    expect(msFor(() => placeKey(text))).toBeLessThan(100);
    expect(msFor(() => placeNames(text))).toBeLessThan(100);
    expect(msFor(() => placeTowns(text))).toBeLessThan(100);
    expect(msFor(() => placeMentions(text))).toBeLessThan(100);
    expect(msFor(() => titleKey('Backend Engineer (London)', text))).toBeLessThan(100);
  });
});

describe('posting prints on hostile input', () => {
  const MB2 = 2_000_000;
  let n = 0;

  it.each([
    ['one word over and over', fill('engineer ', MB2)],
    ['a long run of spaces', `a${' '.repeat(MB2)}x`],
    ['requisition labels with no id', fill('Req ID: JR: ', MB2)],
    [
      'requisition labels with long dashed ids',
      fill('Req ID: R1-2-3-4-5-6-7-8-9-0-1-2-3-4-5-6x ', MB2),
    ],
    ['digits and dashes', fill('1-', MB2)],
  ])('a description of %s (2 MB) is printed in well under 500 ms', (_name, text) => {
    expect(
      msFor(() =>
        openingPrint({
          company: 'Acme',
          board: '1',
          title: 'Engineer',
          locationText: null,
          descriptionText: text,
        }),
      ),
    ).toBeLessThan(500);
  });

  it.each([
    ['one short list of places over and over', fill('London or Paris. ', MB2)],
    ['a new place in every list', fill('London or Town. ', MB2).replace(/Town/g, () => `T${n++}`)],
    ['one long list with no stop', fill('London, Paris or ', MB2)],
    ['capitals and list marks', fill('A, B; C/ D (E) [F] or ', MB2)],
    ['stops after words', fill('London. Or. ', MB2)],
  ])(
    'a description of %s (2 MB) in London is read for places in well under 500 ms',
    (_name, text) => {
      expect(msFor(() => openingPlaces('London', text))).toBeLessThan(500);
    },
  );

  it('a description is read up to MAX_SKETCH_CHARS for the places it names', () => {
    const head = fill('build our api in go and ship ', MAX_SKETCH_CHARS);
    expect(openingPlaces('London', `${head}\nLondon or Paris.`).namedPlaces).toEqual(['london']);
  });

  it.each([
    ['brackets', fill('(', KB80)],
    ['bracketed numbers', fill('(12345678901234567890', KB80)],
    ['hashes and digits', fill('#1', KB80)],
  ])('a title of %s (80 KB) is read for requisitions in well under 100 ms', (_name, title) => {
    expect(msFor(() => requisitionIds(title, ''))).toBeLessThan(100);
  });

  it('a description is read up to MAX_SKETCH_CHARS for its sketch and its requisitions', () => {
    const head = fill('build our api in go and ship ', MAX_SKETCH_CHARS);
    expect(textSketch(`${head} Req ID: 4273634028 and more words to shingle`)).toEqual(
      textSketch(head),
    );
    expect(requisitionIds('Engineer', `${head} Req ID: 4273634028`)).toEqual([]);
  });
});

describe('dedup key length caps', () => {
  it('a title is read up to MAX_TITLE_CHARS, at least four times the longest real one (246 chars)', () => {
    expect(MAX_TITLE_CHARS).toBeGreaterThanOrEqual(4 * 246);
    const title = fill('Backend ', MAX_TITLE_CHARS) + 'Frontend';
    expect(titleKey(title, null)).toBe(titleKey(title.slice(0, MAX_TITLE_CHARS), null));
    expect(titleKey(title, null)).not.toContain('frontend');
  });

  it('a company name is read up to MAX_COMPANY_CHARS, at least four times the longest real one (102 chars)', () => {
    expect(MAX_COMPANY_CHARS).toBeGreaterThanOrEqual(4 * 102);
    const name = fill('Acme ', MAX_COMPANY_CHARS) + 'Robotics';
    expect(companyKey(name)).toBe(companyKey(name.slice(0, MAX_COMPANY_CHARS)));
    expect(companyKey(name)).not.toContain('robotics');
  });

  it('a location text is read up to MAX_LOCATION_CHARS, at least four times the longest real one (1,840 chars)', () => {
    expect(MAX_LOCATION_CHARS).toBeGreaterThanOrEqual(4 * 1840);
    const unit = 'London; ';
    const londons = unit.repeat(Math.floor(MAX_LOCATION_CHARS / unit.length));
    const text = londons.padEnd(MAX_LOCATION_CHARS, ' ') + 'Paris';
    expect(placeKey(text)).toBe('london');
    expect(placeNames(text).has('paris')).toBe(false);
  });

  it('the whole dedup key reads the same capped parts', () => {
    const input = {
      company: fill('Acme ', MAX_COMPANY_CHARS) + 'Robotics',
      title: fill('Backend ', MAX_TITLE_CHARS) + 'Frontend',
      locationText: fill('London; ', MAX_LOCATION_CHARS) + 'Paris',
    };
    expect(dedupKey(input)).toBe(
      dedupKey({
        company: input.company.slice(0, MAX_COMPANY_CHARS),
        title: input.title.slice(0, MAX_TITLE_CHARS),
        locationText: input.locationText.slice(0, MAX_LOCATION_CHARS),
      }),
    );
  });
});
