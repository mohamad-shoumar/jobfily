import { describe, expect, it } from 'vitest';
import fixture from './__fixtures__/tune-pairs.json' with { type: 'json' };
import {
  MAX_LIST_SENTENCE_CHARS,
  MAX_NAMED_PLACES,
  MAX_PLACES,
  openingPlaces,
  placesTied,
} from './place-ties.js';

// Real postings from the eval 5 tune split (__fixtures__/tune-pairs.json names each one). Where a
// case has no real sample in that split, the text is made up and says so.
type Side = (typeof fixture.pairs)[number]['a'];
const pair = (id: string) => fixture.pairs.find((p) => p.id === id)!;
const placesOf = (p: Side) => openingPlaces(p.locationText, p.descriptionText);
const tied = (id: string) => placesTied(placesOf(pair(id).a), placesOf(pair(id).b));

describe('openingPlaces: where a posting is, and the places it names for itself', () => {
  it('its places are bare names, one per place its key holds (Interstates, LS3P, Twitch)', () => {
    expect(placesOf(pair('pair-126').a).places).toEqual(['sioux center']);
    expect(placesOf(pair('pair-126').b).places).toEqual(['sioux falls']);
    expect(placesOf(pair('pair-338').b).places).toEqual(['asheville']);
    expect(placesOf(pair('pair-378').b).places).toEqual(['seattle']);
  });

  it('names the places a sentence with "or" gives as alternatives to its own (Interstates)', () => {
    // "This position is based in Sioux Falls, SD; Sioux Center, IA; or Omaha, NE, ..."
    const { namedPlaces } = placesOf(pair('pair-126').a);
    expect(namedPlaces).toEqual(expect.arrayContaining(['sioux falls', 'sioux center', 'omaha']));
    expect(namedPlaces).not.toContain('based in');
    expect(namedPlaces).not.toContain('this position is based in sioux falls');
  });

  it('names every town its location text lists, though its key reads only the first (LS3P)', () => {
    const { places, namedPlaces } = placesOf(pair('pair-338').b);
    expect(places).toEqual(['asheville']);
    expect(namedPlaces).toEqual(expect.arrayContaining(['asheville', 'charlotte', 'raleigh']));
  });

  it('a list joined by "and" names nothing: it is where the company has offices (Trainline)', () => {
    const p = pair('pair-354').a;
    expect(p.descriptionText).toContain('working across London, Paris, Barcelona, Milan');
    expect(placesOf(p)).toEqual({ places: ['london'], namedPlaces: ['london'] });
  });

  it("a country after a town is where the town is, not another place it names (Interstates' state)", () => {
    expect(openingPlaces('Cambridge, UK', '')).toEqual({
      places: ['cambridge'],
      namedPlaces: ['cambridge'],
    });
    expect(openingPlaces('Remote - US', '')).toEqual({
      places: ['united states'],
      namedPlaces: ['united states'],
    });
  });

  it('a bare "Remote" is no place, and its text names none', () => {
    const text = 'You can work from London or Paris.'; // made up: no tune posting has both
    expect(openingPlaces('Remote', text)).toEqual({ places: [], namedPlaces: [] });
    expect(openingPlaces(null, text)).toEqual({ places: [], namedPlaces: [] });
  });

  // The cases below have no real sample in the tune split; each text is made up to pin one edge.
  it("reads only a sentence that names one of the posting's own places", () => {
    expect(openingPlaces('Berlin', 'Work from Paris or Madrid.').namedPlaces).toEqual(['berlin']);
    expect(openingPlaces('Berlin', 'Work from Paris, Berlin or Madrid.').namedPlaces).toEqual([
      'berlin',
      'madrid',
      'paris',
      'work', // a capital at the start of a sentence: no posting's place, so it never ties
    ]);
  });

  it('reads only a sentence that says "or"', () => {
    expect(openingPlaces('Berlin', 'Work from Paris, Berlin and Madrid.').namedPlaces).toEqual([
      'berlin',
    ]);
    expect(openingPlaces('Berlin', 'Berlin, Madrid. Paris or Rome.').namedPlaces).toEqual([
      'berlin',
    ]);
  });

  it(`reads no sentence longer than ${MAX_LIST_SENTENCE_CHARS} characters`, () => {
    const pad = (n: number) => `Berlin or Madrid${' x'.repeat(n)}.`;
    expect(pad(140).length).toBeLessThanOrEqual(MAX_LIST_SENTENCE_CHARS);
    expect(openingPlaces('Berlin', pad(140)).namedPlaces).toContain('madrid');
    expect(pad(143).length).toBeGreaterThan(MAX_LIST_SENTENCE_CHARS);
    expect(openingPlaces('Berlin', pad(143)).namedPlaces).toEqual(['berlin']);
  });

  it('a sentence ends at a newline or a stop after a word, not after "St." or "Ft."', () => {
    expect(openingPlaces('Denver', 'Denver or St. Louis.').namedPlaces).toContain('st louis');
    expect(openingPlaces('Denver', 'Denver.\nOr Boston.').namedPlaces).toEqual(['denver']);
    expect(openingPlaces('Denver', 'Denver is great. Or Boston.').namedPlaces).toEqual(['denver']);
  });

  it('"US" in capitals is the United States; "us" is a word', () => {
    expect(openingPlaces('Remote - US', 'Join us in London or Paris.').namedPlaces).toEqual([
      'united states',
    ]);
    expect(openingPlaces('Remote - US', 'Based in the US or London.').namedPlaces).toContain(
      'london',
    );
  });

  it('"or" and "and" are list words only in lower case: "OR" is Oregon', () => {
    // Made up: no tune posting lists offices by state code.
    expect(
      openingPlaces('Portland, OR', 'Offices in Portland, OR and Seattle, WA.').namedPlaces,
    ).toEqual(['portland']);
    expect(openingPlaces('Portland, OR', 'Portland, OR or Seattle, WA.').namedPlaces).toContain(
      'seattle',
    );
  });

  it('a word of three letters or fewer is a place only in capitals: "can" is not Canada', () => {
    // Samsara's "Remote - Canada" posting (tune pair-331) says "all members of our team can
    // contribute effectively, whether they are working on-site, in a hybrid model, or fully remotely".
    const text =
      'All members of our team can contribute, whether on-site, hybrid, or fully remotely.';
    expect(openingPlaces('Remote - Canada', text).namedPlaces).toEqual(['canada']);
    expect(openingPlaces('Remote - Canada', 'Based in CAN or the USA.').namedPlaces).toContain(
      'united states',
    );
  });

  it('a place in the text is spelled as in a location ("NYC", "Bengaluru")', () => {
    expect(openingPlaces('New York City', 'In NYC or Austin.').namedPlaces).toContain('austin');
    expect(openingPlaces('Pune', 'In Bengaluru or Pune.').namedPlaces).toContain('bangalore');
  });

  it(`keeps at most ${MAX_PLACES} places and ${MAX_NAMED_PLACES} names, its own places kept`, () => {
    const towns = Array.from({ length: 80 }, (_, i) => `Town${String(i).padStart(2, '0')}`);
    const many = openingPlaces(towns.join(' / '), '');
    expect(many.places).toHaveLength(MAX_PLACES);
    expect(many.namedPlaces).toHaveLength(MAX_NAMED_PLACES);
    expect(many.namedPlaces).toEqual(expect.arrayContaining(many.places));
    expect(many.namedPlaces).toEqual([...many.namedPlaces].sort());
  });
});

describe('placesTied: two places one of the postings names for itself (decision 14 a)', () => {
  it('the text names both places as alternatives (Interstates, New Leaf Energy)', () => {
    expect(tied('pair-126')).toBe(true);
    expect(tied('pair-417')).toBe(true);
  });

  it("one posting's location list names the other's place (LS3P)", () => {
    expect(tied('pair-338')).toBe(true);
  });

  it('identical text with nothing tying the places is no tie (Vynyl, Seattle and Dallas)', () => {
    const p = pair('pair-387');
    expect(p.a.descriptionText).toBe(p.b.descriptionText);
    expect(tied('pair-387')).toBe(false);
  });

  it('offices listed with "and" are no tie (Trainline, London and Barcelona)', () => {
    expect(tied('pair-354')).toBe(false);
  });

  it('two postings that share a place are not tied here: that is the key (Inovalon, Hyderabad)', () => {
    expect(tied('pair2-009')).toBe(false);
  });

  it('a posting with no place ties to nothing', () => {
    const london = openingPlaces('London', 'London or Paris.'); // made up
    expect(placesTied(london, openingPlaces('Remote', ''))).toBe(false);
    expect(placesTied(openingPlaces('Remote', ''), london)).toBe(false);
  });

  it('either posting may name both, and the answer is the same both ways', () => {
    const lists = openingPlaces('Paris', 'Paris or Lyon.'); // made up
    const lyon = openingPlaces('Lyon', '');
    expect(placesTied(lists, lyon)).toBe(true);
    expect(placesTied(lyon, lists)).toBe(true);
    for (const p of fixture.pairs) {
      expect(placesTied(placesOf(p.a), placesOf(p.b))).toBe(
        placesTied(placesOf(p.b), placesOf(p.a)),
      );
    }
  });

  it('a posting listed in several places is tied by any one of them', () => {
    const lists = openingPlaces('Paris / Nice', 'Paris or Lyon.'); // made up
    expect(lists.places).toEqual(['nice', 'paris']);
    const lyon = openingPlaces('Lyon / Lille', '');
    expect(placesTied(lists, lyon)).toBe(true);
    expect(placesTied(lyon, lists)).toBe(true);
  });

  it('naming one of the two places is not enough', () => {
    const lists = openingPlaces('Paris', 'Paris or Lyon.'); // made up
    expect(placesTied(lists, openingPlaces('Nice', ''))).toBe(false);
    expect(placesTied(openingPlaces('Nice', ''), lists)).toBe(false);
  });
});
