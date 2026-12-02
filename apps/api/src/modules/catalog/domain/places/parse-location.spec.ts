import { describe, expect, it } from 'vitest';
import { countriesOf, MAX_LOCATION_CHARS, parseLocation } from './parse-location.js';

/**
 * Wall-clock guards hold in unit runs and CI. Under Stryker every statement is instrumented (a
 * 4,000-character location took 192 ms), so they step aside there; behaviour tests still run.
 */
const timed = it.skipIf(process.env.STRYKER_MUTATOR_WORKER !== undefined);

// Every location string here is real: from evals/tagger/tune.json inputs or from the 2026-11-28 bulk
// crawl (not in the repo), as the board adapters print it. The board and
// count after a string say where it came from and how often it was seen.
/** Fastest of three runs, in ms: backtracking is slow every time, a garbage-collection pause once. */
function fastest(run: () => void): number {
  let best = Infinity;
  for (let i = 0; i < 3; i++) {
    const started = performance.now();
    run();
    best = Math.min(best, performance.now() - started);
  }
  return best;
}
const countries = (text: string | null) => countriesOf(parseLocation(text));

describe('parseLocation: the four boards as they write places', () => {
  it('reads Greenhouse "City, Region, Country" as one place with all three parts', () => {
    // greenhouse, 1533 postings
    expect(parseLocation('New York, New York, United States').places).toEqual([
      {
        text: 'New York, New York, United States',
        start: 0,
        end: 33,
        city: 'New York',
        region: 'US-NY',
        country: 'US',
      },
    ]);
  });

  it('reads Greenhouse commas with no spaces', () => {
    expect(parseLocation('Reston,Virginia,United States').places).toEqual([
      expect.objectContaining({ city: 'Reston', region: 'US-VA', country: 'US' }),
    ]);
  });

  it('splits Lever places on "; " and keeps each country', () => {
    expect(countries('Frankfurt; Montreal')).toEqual(['DE', 'CA']);
    expect(parseLocation('Frankfurt; Montreal').places.map((p) => p.text)).toEqual([
      'Frankfurt',
      'Montreal',
    ]);
  });

  it('splits Ashby places on " / "', () => {
    expect(countries('Paris / Amsterdam / Munich / London / Berlin')).toEqual([
      'FR',
      'NL',
      'DE',
      'GB',
    ]);
    expect(countries('San Jose / Taipei')).toEqual(['US', 'TW']);
  });

  it('splits on a slash with no spaces', () => {
    expect(countries('Hyderabad/Bangalore')).toEqual(['IN']);
    expect(parseLocation('United States/Canada').places.map((p) => p.country)).toEqual([
      'US',
      'CA',
    ]);
  });

  it('reads Workable "City, Region, Country" with a region the tables do not know', () => {
    const [paris] = parseLocation('Paris, Île-de-France, France').places;
    expect(paris).toEqual(
      expect.objectContaining({ city: 'Paris', region: 'Île-de-France', country: 'FR' }),
    );
    expect(countries('Bengaluru, Karnataka, India / Chennai, Tamil Nadu, India')).toEqual(['IN']);
    expect(
      parseLocation('Bengaluru, Karnataka, India / Chennai, Tamil Nadu, India').places,
    ).toEqual([
      expect.objectContaining({ city: 'Bengaluru', region: 'IN-KA', country: 'IN' }),
      expect.objectContaining({ city: 'Chennai', region: 'IN-TN', country: 'IN' }),
    ]);
  });

  it('reads country first: "Canada - Toronto", "United Kingdom, London", "CH - Zurich, Switzerland"', () => {
    expect(parseLocation('Canada - Toronto').places).toEqual([
      expect.objectContaining({ city: 'Toronto', country: 'CA', text: 'Canada - Toronto' }),
    ]);
    expect(parseLocation('United Kingdom, London').places).toEqual([
      expect.objectContaining({ city: 'London', country: 'GB' }),
    ]);
    expect(parseLocation('CH - Zurich, Switzerland').places).toEqual([
      expect.objectContaining({ city: 'Zurich', country: 'CH' }),
    ]);
  });

  it('reads a region first: "Massachusetts - Boston" (lever, 225)', () => {
    expect(parseLocation('Massachusetts - Boston').places).toEqual([
      expect.objectContaining({ city: 'Boston', region: 'US-MA', country: 'US' }),
    ]);
  });

  it('reads a list of bare cities joined by commas as several places', () => {
    expect(parseLocation('Calgary, Edmonton, Toronto').places.map((p) => p.city)).toEqual([
      'Calgary',
      'Edmonton',
      'Toronto',
    ]);
    expect(parseLocation('Ann Arbor, MI, Blacksburg, Va').places).toEqual([
      expect.objectContaining({ city: 'Ann Arbor', region: 'US-MI', country: 'US' }),
      expect.objectContaining({ city: 'Blacksburg', region: 'US-VA', country: 'US' }),
    ]);
  });

  it('says a place once when the board repeats it: "Singapore, Singapore", "Hong Kong, Hong Kong SAR"', () => {
    expect(parseLocation('Singapore, Singapore').places).toEqual([
      expect.objectContaining({ city: 'Singapore', country: 'SG' }),
    ]);
    expect(countries('Hong Kong, Hong Kong SAR')).toEqual(['HK']);
  });
});

describe('parseLocation: states, provinces and two-letter codes', () => {
  it('reads two letters after a city as a US state, not a country ("Venice, CA" is California)', () => {
    expect(parseLocation('Venice, CA').places).toEqual([
      expect.objectContaining({ city: 'Venice', region: 'US-CA', country: 'US' }),
    ]);
    expect(countries('Mobile, AL')).toEqual(['US']);
    expect(countries('Omaha, NE')).toEqual(['US']);
    expect(countries('Indianapolis, Indiana, United States')).toEqual(['US']);
  });

  it('reads a Canadian, Brazilian or Indian region after a city', () => {
    expect(countries('Ottawa, ON')).toEqual(['CA']);
    expect(countries('Surrey, BC, Canada')).toEqual(['CA']);
    expect(countries('Campinas, SP')).toEqual(['BR']);
    expect(countries('Noida, Uttar Pradesh')).toEqual(['IN']);
  });

  it('lets a region beat the city table: "London, Ontario" is Canada', () => {
    // lever 6, greenhouse 4
    expect(countries('London, Ontario')).toEqual(['CA']);
  });

  it('picks the region that fits the city when an abbreviation has two meanings', () => {
    // WA is Washington and Western Australia: Bellevue is in the US, Perth in Australia.
    expect(countries('Livingston, NJ / New York, NY / Sunnyvale, CA / Bellevue, WA')).toEqual([
      'US',
    ]);
    expect(parseLocation('Perth, Western Australia, Australia').places[0]!.region).toBe('AU-WA');
  });

  it('reads two letters as the country when no state fits the city ("Toronto, CA", greenhouse 2)', () => {
    expect(countries('Toronto, CA')).toEqual(['CA']);
  });

  it('reads a country code after the state ("Seattle, WA, US", ashby 166)', () => {
    expect(parseLocation('Seattle, WA, US').places).toEqual([
      expect.objectContaining({ city: 'Seattle', region: 'US-WA', country: 'US' }),
    ]);
  });

  it('tells Georgia the state from Georgia the country by the city before it', () => {
    expect(countries('Atlanta, Georgia')).toEqual(['US']);
    expect(countries('Tbilisi, Georgia')).toEqual(['GE']);
    expect(countries('Georgia')).toEqual(['GE']);
  });

  it('reads "Washington, DC" and "Washington, D.C." as the US', () => {
    expect(parseLocation('Washington, DC').places).toEqual([
      expect.objectContaining({ city: 'Washington', region: 'US-DC', country: 'US' }),
    ]);
    expect(countries('Washington, D.C.')).toEqual(['US']);
  });

  it('reads a state name before a state code as a town named after it ("Wyoming, PA", ashby 7)', () => {
    expect(parseLocation('Wyoming, PA').places).toEqual([
      expect.objectContaining({ city: 'Wyoming', region: 'US-PA', country: 'US' }),
    ]);
  });

  it('reads a state glued on with no comma ("Olathe KS", "Atlanta GA")', () => {
    expect(parseLocation('Atlanta GA').places).toEqual([
      expect.objectContaining({ city: 'Atlanta', region: 'US-GA', country: 'US' }),
    ]);
    expect(countries('Olathe KS')).toEqual(['US']);
  });

  it('reads a bare state or province as its country', () => {
    expect(countries('New Jersey; New York; Connecticut')).toEqual(['US']);
    expect(parseLocation('Southern California').places).toEqual([
      expect.objectContaining({ region: 'US-CA', country: 'US' }),
    ]);
  });
});

describe('parseLocation: remote, hybrid and office words', () => {
  it('reads "Remote - EMEA" as remote in an area with no country list', () => {
    const parsed = parseLocation('Remote - EMEA');
    expect(parsed.places).toEqual([]);
    expect(parsed.areas).toEqual([{ text: 'EMEA', start: 9, end: 13 }]);
    expect(parsed.workplace).toEqual([{ text: 'Remote', start: 0, end: 6, kind: 'remote' }]);
  });

  it('reads the remote word wherever the board puts it', () => {
    for (const text of ['Remote US', 'US Remote', 'Remote - US', 'USA - Remote', 'US, Remote']) {
      const parsed = parseLocation(text);
      expect(countriesOf(parsed), text).toEqual(['US']);
      expect(
        parsed.workplace.map((w) => w.kind),
        text,
      ).toEqual(['remote']);
    }
    expect(countries('Remote (US) / Remote (Canada)')).toEqual(['US', 'CA']);
    expect(countries('United States (Remote)')).toEqual(['US']);
  });

  it('reads "Hybrid - New York, NY" (greenhouse 25) as hybrid in New York', () => {
    const parsed = parseLocation('Hybrid - New York, NY');
    expect(parsed.workplace).toEqual([{ text: 'Hybrid', start: 0, end: 6, kind: 'hybrid' }]);
    expect(parsed.places).toEqual([
      expect.objectContaining({ text: 'New York, NY', city: 'New York', country: 'US' }),
    ]);
  });

  it('reads "Sofia, Bulgaria - Hybrid" and "Los Angeles (Remote Accepted)"', () => {
    expect(parseLocation('Sofia, Bulgaria - Hybrid').workplace[0]!.kind).toBe('hybrid');
    const la = parseLocation('Los Angeles (Remote Accepted)');
    expect(la.workplace).toEqual([{ text: 'Remote', start: 13, end: 19, kind: 'remote' }]);
    expect(countriesOf(la)).toEqual(['US']);
  });

  it('reads "Office" after a city as an office word and "HQ" as part of the name', () => {
    const office = parseLocation('Tel Aviv Office');
    expect(office.workplace).toEqual([{ text: 'Office', start: 9, end: 15, kind: 'onsite' }]);
    expect(office.places[0]!.city).toBe('Tel Aviv');
    const hq = parseLocation('San Diego HQ');
    expect(hq.workplace).toEqual([]);
    expect(countriesOf(hq)).toEqual(['US']);
  });

  it('reads "On-site" and "Home based" as workplace words', () => {
    expect(parseLocation('Greater Boston (Woburn, MA) – On-site/Hybrid').workplace).toEqual([
      expect.objectContaining({ text: 'On-site', kind: 'onsite' }),
      expect.objectContaining({ text: 'Hybrid', kind: 'hybrid' }),
    ]);
    expect(parseLocation('Home based - Worldwide').workplace).toEqual([
      expect.objectContaining({ text: 'Home based', kind: 'remote' }),
    ]);
  });

  it('reads a bare "Remote" or "Hybrid" as a workplace word with no place', () => {
    expect(parseLocation('Remote')).toEqual(
      expect.objectContaining({ places: [], areas: [], anywhere: null }),
    );
    expect(parseLocation('Hybrid').places).toEqual([]);
  });
});

describe('parseLocation: anywhere and areas', () => {
  it('reads "Worldwide", "Anywhere" and "Global" on their own as anywhere', () => {
    expect(parseLocation('Home based - Worldwide').anywhere).toEqual({
      text: 'Worldwide',
      start: 13,
      end: 22,
    });
    expect(parseLocation('Remote, Global').anywhere?.text).toBe('Global');
    expect(parseLocation('Remote (Anywhere)').anywhere?.text).toBe('Anywhere');
  });

  it('reads "Anywhere in the United States" as the US, not anywhere', () => {
    const parsed = parseLocation('Anywhere in the United States');
    expect(parsed.anywhere).toBeNull();
    expect(countriesOf(parsed)).toEqual(['US']);
  });

  it('keeps an area or "anywhere" next to a country as a qualifier of it', () => {
    const emea = parseLocation('Remote, Germany, EMEA');
    expect(emea.areas).toEqual([]);
    expect(emea.qualifiers.map((q) => q.text)).toEqual(['EMEA']);
    expect(countriesOf(emea)).toEqual(['DE']);
    const india = parseLocation('India (Anywhere)');
    expect(india.anywhere).toBeNull();
    expect(india.qualifiers.map((q) => q.text)).toEqual(['Anywhere']);
  });

  it('keeps an area that is its own place even when other places name countries', () => {
    const parsed = parseLocation('East Coast, US / Remote Europe / Eastern Canada');
    expect(parsed.areas.map((a) => a.text)).toEqual(['Europe']);
    expect(countriesOf(parsed)).toEqual(['US', 'CA']);
    expect(parseLocation('Remote (Europe) / Europe / Amsterdam').areas).toHaveLength(2);
  });
});

describe('parseLocation: names it has to work at', () => {
  it('folds accents and case: "İstanbul", "São Paulo, Brazil", "Taubate, Sao Paulo, Brasil"', () => {
    expect(countries('İstanbul')).toEqual(['TR']);
    expect(countries('São Paulo, Brazil')).toEqual(['BR']);
    expect(countries('Taubate, Sao Paulo, Brasil')).toEqual(['BR']);
  });

  it('reads a known city at the end of a longer name ("Strava London", "Eastern US - Remote")', () => {
    expect(countries('Strava London')).toEqual(['GB']);
    expect(countries('Eastern US - Remote')).toEqual(['US']);
  });

  it('reads a direction word before a region or country as narrowing it ("Northern VA", lever 8)', () => {
    expect(parseLocation('Northern VA').places).toEqual([
      expect.objectContaining({ region: 'US-VA', country: 'US' }),
    ]);
    expect(countries('Remote - Central US')).toEqual(['US']);
    expect(countries('Western Sydney')).toEqual(['AU']);
  });

  it('does not read a country out of a US town named after one ("South Jordan, Utah", "West Lebanon, NH")', () => {
    expect(countries('South Jordan, Utah')).toEqual(['US']);
    expect(countries('West Lebanon, NH')).toEqual(['US']);
  });

  it('reads "and", "&" and "+" as joining places unless the whole is one name', () => {
    expect(countries('Remote (US + Canada Only)')).toEqual(['US', 'CA']);
    expect(countries('United States and Ontario, Canada')).toEqual(['US', 'CA']);
    expect(countries('Bosnia and Herzegovina')).toEqual(['BA']);
  });

  it('reads "LA" alone as Los Angeles, not Laos', () => {
    expect(countries('LA')).toEqual(['US']);
  });

  it('keeps "The Hague" whole and drops "Greater" and "Area" around a name', () => {
    expect(countries('The Hague')).toEqual(['NL']);
    expect(countries('Greater Seattle Area')).toEqual(['US']);
    expect(countries('San Francisco Bay Area')).toEqual(['US']);
  });

  it('keeps a town the tables do not know as a place with no country, never a guess', () => {
    // "Rijeka" (43 bulk postings) was never written with a country, so the table has no row.
    expect(parseLocation('Rijeka').places).toEqual([
      { text: 'Rijeka', start: 0, end: 6, city: 'Rijeka', region: null, country: null },
    ]);
    expect(countries('Metzingen / Riederich')).toEqual([]);
  });

  it('skips a town it does not know but keeps the place after it ("Bolt Farm - Whitwell, TN")', () => {
    expect(countries('Bolt Farm - Whitwell, TN')).toEqual(['US']);
  });

  it('names nothing for a null, empty or "N/A" field', () => {
    for (const text of [null, '', '  ', 'N/A', 'TBD']) {
      expect(parseLocation(text)).toEqual({
        places: [],
        areas: [],
        anywhere: null,
        qualifiers: [],
        workplace: [],
      });
    }
  });
});

describe('parseLocation: quoting and size', () => {
  const samples = [
    'McLean, Virginia, United States; New York, New York, United States; Richmond, Virginia, United States',
    'Remote - US / Boston, MA / New York, NY',
    'Ho Chi Minh City, Ho Chi Minh, Vietnam / Hanoi, Ha Noi, Vietnam / Da Nang, Hai Chau, Vietnam',
    'Tempe, AZ: W. Warner Rd/I-10',
    'Pangyo (Software Dream Center), South Korea',
    'Hybrid - San Francisco, New York City',
  ];

  it('gives every place, area and word as the exact text at its offsets', () => {
    for (const text of samples) {
      const parsed = parseLocation(text);
      const spans = [...parsed.places, ...parsed.areas, ...parsed.workplace, ...parsed.qualifiers];
      expect(spans.length, text).toBeGreaterThan(0);
      for (const s of spans) expect(text.slice(s.start, s.end), text).toBe(s.text);
    }
  });

  it('reads only the first MAX_LOCATION_CHARS of a field, which is longer than any real one', () => {
    // The longest of 328k real location texts in the bulk crawl is 1,840 characters.
    expect(MAX_LOCATION_CHARS).toBeGreaterThanOrEqual(1840);
    const long = `London, UK; ${'x'.repeat(MAX_LOCATION_CHARS)}; Paris, France`;
    expect(countries(long)).toEqual(['GB']);
  });

  timed('parses a 200 KB location in under 100 ms (no regex backtracking)', () => {
    for (const unit of ['London, UK / Remote - US; ', 'remote ', 'a, ', 'x/', ' ', '(']) {
      const text = unit.repeat(Math.ceil(200_000 / unit.length));
      expect(
        fastest(() => parseLocation(text)),
        JSON.stringify(unit),
      ).toBeLessThan(100);
    }
  });
});
