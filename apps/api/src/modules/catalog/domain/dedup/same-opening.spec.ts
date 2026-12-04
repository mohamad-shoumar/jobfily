import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/tune-pairs.json' with { type: 'json' };
import { dedupKey } from './dedup-key.js';
import { openingPlaces } from './place-ties.js';
import {
  type OpeningPrint,
  ONE_BOARD_MIN_SIMILARITY,
  TWO_BOARDS_MIN_SIMILARITY,
  companyOf,
  companyOfKey,
  onePlace,
  openingPrint,
  openingSimilarity,
  openingTitleOfKey,
  sameOpening,
} from './same-opening.js';
import { textSketch } from './text-sketch.js';

// Real postings from the eval 5 tune split (__fixtures__/tune-pairs.json names each one). As in the
// eval, the board slug stands in for the company name.
type Side = (typeof fixture.pairs)[number]['a'];
const input = (p: Side, overrides: Partial<Side> = {}) => {
  const q = { ...p, ...overrides };
  return {
    company: q.board,
    board: `${q.ats}/${q.board}`,
    title: q.title,
    locationText: q.locationText,
    descriptionText: q.descriptionText,
  };
};
const pair = (id: string) => fixture.pairs.find((p) => p.id === id)!;
const prints = (id: string) => [openingPrint(input(pair(id).a)), openingPrint(input(pair(id).b))];

const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => from + i);
/** A print with a made-up sketch: 100 hashes for one posting, `shared` of them for the other. */
const withSketch = (board: string, sketch: number[]): OpeningPrint => ({
  key: 'acme|backend engineer|london',
  board,
  sketch,
  requisitions: [],
  places: ['london'],
  namedPlaces: ['london'],
});

describe('openingPrint: what the pair rule compares, stored per posting', () => {
  it("holds the posting's dedup key, board, text sketch, requisitions scoped to the company, and places", () => {
    const p = pair('pair2-063').a;
    expect(openingPrint(input(p))).toEqual({
      key: dedupKey({ company: p.board, title: p.title, locationText: p.locationText }),
      board: 'greenhouse/digitalocean98',
      sketch: textSketch(p.descriptionText),
      requisitions: ['digitalocean98|2026-8145'],
      places: ['denver'],
      namedPlaces: ['denver'],
    });
    expect(openingPlaces(p.locationText, p.descriptionText)).toEqual({
      places: ['denver'],
      namedPlaces: ['denver'],
    });
    expect(companyOf(openingPrint(input(p)))).toBe('digitalocean98');
  });

  it('the company part of a key is what comes before its first bar, the whole of a key with none', () => {
    expect(companyOfKey('acme|backend engineer|london')).toBe('acme');
    expect(companyOfKey('|backend engineer|')).toBe('');
    expect(companyOfKey('acme')).toBe('acme');
  });

  it('the company and title of a key are what comes before its last bar, the whole of a key with none', () => {
    expect(openingTitleOfKey('acme|backend engineer|london;paris')).toBe('acme|backend engineer');
    expect(openingTitleOfKey('acme|backend engineer|')).toBe('acme|backend engineer');
    expect(openingTitleOfKey('acme')).toBe('acme');
  });

  it('a company with no name gets no requisitions: an id alone names no opening', () => {
    expect(openingPrint(input(pair('pair-239').a, { board: '' })).requisitions).toEqual([]);
  });
});

describe('sameOpening: the pair rule (eval 5, data rule 2)', () => {
  it('one board, one key, the same text: a re-post of one opening (Process Street)', () => {
    const [a, b] = prints('pair-024');
    expect(a!.key).toBe(b!.key);
    expect(sameOpening(a!, b!)).toBe(true);
  });

  it('one board, one key, text 94% alike: two openings (MongoDB Paris)', () => {
    const [a, b] = prints('pair-011');
    expect(a!.key).toBe(b!.key);
    expect(openingSimilarity(a!, b!)).toBeGreaterThan(0.9);
    expect(sameOpening(a!, b!)).toBe(false);
  });

  it('two boards of one company, one key, a fifth of the text shared: one opening (Kalshi SRE)', () => {
    const [a, b] = prints('pair-271');
    expect(a!.board).not.toBe(b!.board);
    expect(openingSimilarity(a!, b!)).toBeLessThan(0.25);
    expect(sameOpening(a!, b!)).toBe(true);
  });

  it('two companies named Flex, one key, no text shared: two openings', () => {
    const [a, b] = prints('pair-289');
    expect(a!.key).toBe(b!.key);
    expect(openingSimilarity(a!, b!)).toBe(0);
    expect(sameOpening(a!, b!)).toBe(false);
  });

  it('one requisition at one company is one opening, though place or title differ (DigitalOcean, MetroStar)', () => {
    for (const id of ['pair2-063', 'pair-239']) {
      const [a, b] = prints(id);
      expect(a!.key).not.toBe(b!.key);
      expect(sameOpening(a!, b!)).toBe(true);
    }
  });

  it('without the requisition number, Denver and Seattle are two openings', () => {
    const strip = (p: Side) =>
      input(p, { descriptionText: p.descriptionText.replace(/JR: \S+/, '') });
    const a = openingPrint(strip(pair('pair2-063').a));
    const b = openingPrint(strip(pair('pair2-063').b));
    expect(a.requisitions).toEqual([]);
    expect(sameOpening(a, b)).toBe(false);
  });

  it('two requisition numbers are two openings (Wade Trim #3033 and #3035)', () => {
    const [a, b] = prints('pair-187');
    expect(sameOpening(a!, b!)).toBe(false);
  });

  it("another company's posting with the same requisition number is another opening", () => {
    const p = pair('pair2-063');
    const other = openingPrint(input(p.b, { board: 'linode' }));
    expect(other.requisitions).toEqual(['linode|2026-8145']);
    expect(sameOpening(openingPrint(input(p.a)), other)).toBe(false);
  });

  it('two keys and no shared requisition are two openings, even with the same text (Toss)', () => {
    const p = pair('pair2-033');
    const a = openingPrint(input(p.a));
    const b = openingPrint(input(p.b, { descriptionText: p.a.descriptionText }));
    expect(a.key).not.toBe(b.key);
    expect(openingSimilarity(a, b)).toBe(1);
    expect(sameOpening(a, b)).toBe(false);
  });

  it('one title in two places the text names as alternatives is one opening (Interstates, New Leaf Energy)', () => {
    for (const id of ['pair-126', 'pair-417']) {
      const [a, b] = prints(id);
      expect(a!.key).not.toBe(b!.key);
      expect(a!.requisitions).toEqual([]);
      expect(onePlace(a!, b!)).toBe(true);
      expect(sameOpening(a!, b!)).toBe(true);
    }
  });

  it("one title in a place another posting's location list names is one opening (LS3P, Raleigh)", () => {
    const [a, b] = prints('pair-338');
    expect(onePlace(a!, b!)).toBe(true);
    expect(sameOpening(a!, b!)).toBe(true);
  });

  it('a "Job ID" or a "(#...)" number in both is one opening, in any place (Twitch, Encora)', () => {
    for (const id of ['pair-378', 'pair-391']) {
      const [a, b] = prints(id);
      expect(onePlace(a!, b!)).toBe(false);
      expect(sameOpening(a!, b!)).toBe(true);
    }
    const [a, b] = prints('pair-382'); // Encora's "(#20788-7-86)" and "(#20788-7-64)"
    expect(sameOpening(a!, b!)).toBe(false);
  });

  it('two places with identical text and nothing tying them are two openings (Vynyl, Trainline)', () => {
    for (const id of ['pair-387', 'pair-354']) {
      const [a, b] = prints(id);
      expect(openingSimilarity(a!, b!)).toBe(1);
      expect(onePlace(a!, b!)).toBe(false);
      expect(sameOpening(a!, b!)).toBe(false);
    }
  });

  it('tied places on one board still need a copy of the text (Filevine, 0.19 alike)', () => {
    const [a, b] = prints('pair-416');
    expect(onePlace(a!, b!)).toBe(true);
    expect(openingSimilarity(a!, b!)).toBeLessThan(0.2);
    expect(sameOpening(a!, b!)).toBe(false);
  });

  it('tied places on two boards need a copy too: no tune pair shows one opening in two places on two boards (Filevine)', () => {
    const p = pair('pair-416');
    const sf = openingPrint(input(p.a, { ats: 'ashby' }));
    const slc = openingPrint(input(p.b));
    expect(sf.board).not.toBe(slc.board);
    expect(onePlace(sf, slc)).toBe(true);
    expect(sameOpening(sf, slc)).toBe(false);
  });

  it('two levels in one place are two openings, though the text is alike (hyperexponential)', () => {
    const [a, b] = prints('pair-206');
    expect(onePlace(a!, b!)).toBe(false);
    expect(sameOpening(a!, b!)).toBe(false);
  });

  it('two companies named Flex on two job sites, in two places, are two openings', () => {
    const [a, b] = prints('pair-290');
    expect(companyOf(a!)).toBe(companyOf(b!));
    expect(sameOpening(a!, b!)).toBe(false);
  });

  it('two different titles are never tied by their places', () => {
    const p = pair('pair-126');
    const a = openingPrint(input(p.a));
    const b = openingPrint(input(p.b, { title: 'Control Systems Developer' }));
    expect(onePlace(a, b)).toBe(false);
    expect(sameOpening(a, b)).toBe(false);
  });

  it('two companies with no name are never tied by their places', () => {
    const p = pair('pair-126');
    const a = openingPrint(input(p.a, { board: '' }));
    const b = openingPrint(input(p.b, { board: '' }));
    expect(onePlace(a, b)).toBe(false);
    expect(sameOpening(a, b)).toBe(false);
  });

  it('is symmetric', () => {
    for (const p of fixture.pairs) {
      const a = openingPrint(input(p.a));
      const b = openingPrint(input(p.b));
      expect(sameOpening(a, b)).toBe(sameOpening(b, a));
    }
  });
});

describe('the two similarity thresholds, at both sides', () => {
  it(`one board: ${ONE_BOARD_MIN_SIMILARITY} or more is a copy, less is another opening`, () => {
    expect(ONE_BOARD_MIN_SIMILARITY).toBe(0.98);
    const a = withSketch('lever/acme', range(0, 100));
    expect(sameOpening(a, withSketch('lever/acme', range(0, 98)))).toBe(true); // 0.98
    expect(sameOpening(a, withSketch('lever/acme', range(0, 97)))).toBe(false); // 0.97
    expect(sameOpening(a, withSketch('lever/acme', range(0, 100)))).toBe(true); // 1
  });

  it(`two boards: ${TWO_BOARDS_MIN_SIMILARITY} or more shares the opening's text, less is another opening`, () => {
    expect(TWO_BOARDS_MIN_SIMILARITY).toBe(0.1);
    const a = withSketch('lever/acme', range(0, 100));
    expect(sameOpening(a, withSketch('ashby/acme', range(0, 10)))).toBe(true); // 0.10
    expect(sameOpening(a, withSketch('ashby/acme', range(0, 9)))).toBe(false); // 0.09
    // The same 0.10 on one board is far from a copy.
    expect(sameOpening(a, withSketch('lever/acme', range(0, 10)))).toBe(false);
  });

  it('two keys never join on text alone, however alike', () => {
    const a = withSketch('lever/acme', range(0, 100));
    const b = {
      ...withSketch('lever/acme', range(0, 100)),
      key: 'acme|backend engineer|berlin',
      places: ['berlin'],
      namedPlaces: ['berlin'],
    };
    expect(sameOpening(a, b)).toBe(false);
    // Tied by a list of places, the same two are weighed as one place, and need a copy of the
    // text on any board.
    const lists = { ...b, namedPlaces: ['berlin', 'london'] };
    expect(sameOpening(a, lists)).toBe(true);
    expect(sameOpening(a, { ...lists, sketch: range(0, 98) })).toBe(true);
    expect(sameOpening(a, { ...lists, sketch: range(0, 97) })).toBe(false);
    expect(sameOpening(a, { ...lists, board: 'ashby/acme', sketch: range(0, 98) })).toBe(true);
    expect(sameOpening(a, { ...lists, board: 'ashby/acme', sketch: range(0, 97) })).toBe(false);
  });

  it('a shared requisition joins with no text at all', () => {
    const a = { ...withSketch('lever/acme', []), requisitions: ['acme|r3288', 'acme|1234'] };
    const b = {
      ...withSketch('ashby/acme', []),
      key: 'acme|frontend engineer|paris',
      requisitions: ['acme|9999', 'acme|1234'],
    };
    expect(sameOpening(a, b)).toBe(true);
    expect(sameOpening(a, { ...b, requisitions: ['acme|9999'] })).toBe(false);
  });
});
