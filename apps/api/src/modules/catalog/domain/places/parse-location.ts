import { countryByCode, foldName, isFiller, nameFacts, regionsByName } from './lexicon.js';

/** A stretch of the location text, copied exactly, with where it sits in it. */
export interface Span {
  text: string;
  start: number;
  end: number;
}

export type Workplace = 'remote' | 'hybrid' | 'onsite';

/** One place the location names. Each part is null when the text doesn't give it. */
export interface Place extends Span {
  /** The city as written ("Tel Aviv", "Bergkamen"), known to the tables or not. */
  city: string | null;
  /** ISO 3166-2 code when the tables know it ("US-CA"), else the region as written ("Uusimaa"). */
  region: string | null;
  /** ISO 3166-1 alpha-2, or null when nothing in the text settles it ("Rijeka"). */
  country: string | null;
}

/** What a board's location text says, every part pointing back at its own words. */
export interface ParsedLocation {
  places: Place[];
  /**
   * Areas with no country list ("Remote - EMEA", "Europe"), each on its own. An area written next
   * to a country only narrows it ("Remote, Germany, EMEA") and is in `qualifiers`.
   */
  areas: Span[];
  /**
   * "Worldwide", "Anywhere", "Global" on its own: the first one written. "India (Anywhere)" means
   * anywhere in India, so that one is in `qualifiers`.
   */
  anywhere: Span | null;
  /** Areas and "anywhere" words written in the same place as a country. */
  qualifiers: Span[];
  /** Remote, hybrid and office words, in the order written ("Remote", "Hybrid", "Office"). */
  workplace: (Span & { kind: Workplace })[];
}

/** Phrases that say how the job is worked; they wrap a place ("Remote - US", "London Office"). */
function phrases(list: string): Map<string, Workplace | null> {
  const map = new Map<string, Workplace | null>();
  for (const entry of list.split('|')) {
    const [words, kind] = entry.split('=');
    map.set(foldName(words!), (kind as Workplace | undefined) ?? null);
  }
  return map;
}

/** Stripped from either end of a piece before the place is looked up. */
const WORKPLACE = phrases(
  'remote=remote|fully remote=remote|100% remote=remote|full remote=remote|remote first=remote|' +
    'home based=remote|homebased=remote|work from home=remote|wfh=remote|telecommute=remote|' +
    'teletravail=remote|remoto=remote|remota=remote|distributed=remote|' +
    'hybrid=hybrid|hibrido=hybrid|hybride=hybrid|' +
    'on site=onsite|onsite=onsite|in office=onsite|office=onsite|in person=onsite|presencial=onsite|' +
    'accepted|preferred|only|friendly|first|ok|possible|optional|available|based|' +
    'hq|headquarters|headquarter|campus|hub|surroundings',
);

/** Stripped only when the whole piece is not a known name ("The Hague" stays, "the US" loses "the"). */
const NEUTRAL = phrases(
  'in|the|within|from|of|based in|located in|anywhere in|all of|greater|' +
    'area|metro|metro area|metropolitan area|region|city centre|city center|downtown',
);

/** One word of a piece: letters between spaces and dashes. */
interface Word {
  start: number;
  end: number;
  folded: string;
}

function wordsOf(text: string, start: number, end: number): Word[] {
  const words: Word[] = [];
  const pattern = /[^\s\-–—]+/g;
  const slice = text.slice(start, end);
  for (const m of slice.matchAll(pattern)) {
    const from = start + m.index;
    words.push({ start: from, end: from + m[0].length, folded: foldName(m[0]) });
  }
  return words;
}

/**
 * The longest phrase of `table` (up to 3 words) at the start or end of words[lo..hi), as a word
 * count. Works on indexes, never copies, so a 200 KB piece is read in linear time.
 */
function phraseAt(
  words: Word[],
  lo: number,
  hi: number,
  table: Map<string, Workplace | null>,
  atEnd: boolean,
): number {
  for (let n = Math.min(3, hi - lo); n > 0; n--) {
    const from = atEnd ? hi - n : lo;
    if (table.has(joinWords(words, from, from + n))) return n;
  }
  return 0;
}

function joinWords(words: Word[], from: number, to: number): string {
  return words
    .slice(from, to)
    .map((w) => w.folded)
    .join(' ');
}

/** No place name in the tables is longer; a longer piece is read as unknown words. */
const MAX_NAME_WORDS = 6;

/** What one piece of the location means. */
type Reading =
  | { kind: 'area'; span: Span }
  | { kind: 'anywhere'; span: Span }
  | {
      kind: 'place';
      span: Span;
      country: string | null;
      regions: string[];
      cityCountry: string | null;
    };

function span(text: string, start: number, end: number): Span {
  return { text: text.slice(start, end), start, end };
}

/** A name the tables know, or null. */
function lookup(text: string, s: Span): Reading | null {
  const facts = nameFacts(s.text);
  if (facts.anywhere) return { kind: 'anywhere', span: s };
  if (facts.area) return { kind: 'area', span: s };
  const city = facts.cityCountry;
  // "LA" alone is Los Angeles, not Laos: a code the city table knows reads as the city.
  const country = (city === null ? countryByCode(s.text) : null) ?? facts.country;
  if (country === null && facts.regions.length === 0 && city === null) return null;
  return { kind: 'place', span: s, country, regions: facts.regions, cityCountry: city };
}

/** "Atlanta GA", "Austin Texas": a place with its region glued on, read as two pieces. */
function splitRegion(text: string, words: Word[]): Reading[] | null {
  for (const n of [2, 1]) {
    if (words.length <= n) continue;
    const tail = span(text, words[words.length - n]!.start, words[words.length - 1]!.end);
    const regions = regionsByName(tail.text);
    if (regions.length === 0) continue;
    const head = span(text, words[0]!.start, words[words.length - n - 1]!.end);
    const headReading = lookup(text, head) ?? unknown(head);
    return [headReading, { kind: 'place', span: tail, country: null, regions, cityCountry: null }];
  }
  return null;
}

function unknown(s: Span): Reading {
  return { kind: 'place', span: s, country: null, regions: [], cityCountry: null };
}

/** Reads one piece, stripping its remote/office words into `workplace`. */
function readPiece(
  text: string,
  start: number,
  end: number,
  workplace: ParsedLocation['workplace'],
): Reading[] {
  const all = wordsOf(text, start, end);
  let lo = 0;
  let hi = all.length;
  for (let changed = true; changed && hi > lo;) {
    changed = false;
    for (const atEnd of [false, true]) {
      const n = phraseAt(all, lo, hi, WORKPLACE, atEnd);
      if (n === 0) continue;
      const from = atEnd ? hi - n : lo;
      const kind = WORKPLACE.get(joinWords(all, from, from + n));
      if (kind) workplace.push({ ...span(text, all[from]!.start, all[from + n - 1]!.end), kind });
      if (atEnd) hi -= n;
      else lo += n;
      changed = true;
      if (hi === lo) break;
    }
  }
  if (hi === lo) return [];
  const core = span(text, all[lo]!.start, all[hi - 1]!.end);
  if (isFiller(core.text)) return [];
  if (hi - lo > MAX_NAME_WORDS) return splitJoined(text, core, workplace) ?? [unknown(core)];
  const known = lookup(text, core);
  if (known) return [known];

  // Not a known name: drop "the", "Greater", "Area" and the like, then leading words
  // ("Eastern Canada", "Strava London"), then try a glued-on region ("Atlanta GA").
  for (let changed = true; changed && hi - lo > 1;) {
    changed = false;
    for (const atEnd of [false, true]) {
      const n = phraseAt(all, lo, hi, NEUTRAL, atEnd);
      if (n === 0 || n >= hi - lo) continue;
      if (atEnd) hi -= n;
      else lo += n;
      changed = true;
    }
  }
  const words = all.slice(lo, hi);
  const trimmed = span(text, words[0]!.start, words[words.length - 1]!.end);
  const found = lookup(text, trimmed);
  if (found) return [found];
  return (
    splitJoined(text, trimmed, workplace) ??
    splitRegion(text, words) ?? [fromTail(text, words) ?? unknown(trimmed)]
  );
}

/** "US and Canada", "US + Canada", "Paris & Lyon": each side read on its own. */
function splitJoined(
  text: string,
  s: Span,
  workplace: ParsedLocation['workplace'],
): Reading[] | null {
  const readings: Reading[] = [];
  let from = s.start;
  for (const m of s.text.matchAll(/ (?:and|&|\+) /gi)) {
    readings.push(...readPiece(text, from, s.start + m.index, workplace));
    from = s.start + m.index + m[0].length;
  }
  if (from === s.start) return null;
  readings.push(...readPiece(text, from, s.end, workplace));
  return readings;
}

/** Directions that narrow a country or region without naming a place ("Eastern Canada"). */
const DIRECTIONS = new Set(['eastern', 'western', 'northern', 'southern', 'central']);

/**
 * A known name at the end of an unknown piece. A city name may follow anything ("Strava London",
 * "Moorgate London"); a country or region only follows a direction word ("Southern California"),
 * since "South Jordan" and "West Lebanon" are US towns.
 */
function fromTail(text: string, words: Word[]): Reading | null {
  for (let i = 1; i < words.length; i++) {
    const tail = lookup(text, span(text, words[i]!.start, words[words.length - 1]!.end));
    if (tail?.kind !== 'place') continue;
    if (tail.cityCountry !== null) return { ...tail, country: null, regions: [] };
    if (i === 1 && DIRECTIONS.has(words[0]!.folded)) return tail;
  }
  return null;
}

/** A place being put together from its pieces ("Paris", "Île-de-France", "France"). */
interface Draft {
  start: number;
  end: number;
  city: string | null;
  cityCountry: string | null;
  region: string | null;
  /** The words of a region read on its own, kept in case a region follows and makes it a town. */
  regionText: string | null;
  regionKnown: boolean;
  country: string | null;
}

function emptyDraft(start: number): Draft {
  return {
    start,
    end: start,
    city: null,
    cityCountry: null,
    region: null,
    regionText: null,
    regionKnown: false,
    country: null,
  };
}

function isEmpty(d: Draft): boolean {
  return d.city === null && d.region === null && d.country === null;
}

/** A known region wins over the city table ("Venice, CA", "London, Ontario"); a written country wins over both. */
function finish(text: string, d: Draft): Place {
  const regionCountry = d.regionKnown && d.region !== null ? d.region.split('-')[0]! : null;
  return {
    ...span(text, d.start, d.end),
    city: d.city,
    region: d.region,
    country: d.country ?? regionCountry ?? d.cityCountry,
  };
}

/** Joins the pieces of one segment (between ";" or "/") into places. */
function joinPieces(text: string, readings: Reading[], out: ParsedLocation): void {
  let d: Draft | null = null;
  let countries = 0;
  const flush = () => {
    if (d && !isEmpty(d)) {
      const place = finish(text, d);
      if (place.country !== null) countries++;
      out.places.push(place);
    }
    d = null;
  };
  const areas: Span[] = [];
  const anywhere: Span[] = [];
  for (const r of readings) {
    if (r.kind === 'area') {
      areas.push(r.span);
      continue;
    }
    if (r.kind === 'anywhere') {
      anywhere.push(r.span);
      continue;
    }
    let cur: Draft = d ?? emptyDraft(r.span.start);
    const name = r.span.text;
    if (cur.city === null && cur.regionText !== null && cur.country === null && r.regions.length) {
      // "Wyoming, PA": a region name followed by a region is a town named after it.
      cur.city = cur.regionText;
      cur.region = null;
      cur.regionKnown = false;
    }
    const regionAfterCity =
      cur.city !== null && !cur.regionKnown && r.regions.length > 0
        ? (r.regions.find((code) => code.startsWith(`${cur.cityCountry}-`)) ??
          (r.country !== null && r.country === cur.cityCountry ? null : r.regions[0]!))
        : null;
    if (regionAfterCity !== null) {
      cur.region = regionAfterCity;
      cur.regionKnown = true;
    } else if (r.country !== null) {
      if (cur.country !== null && cur.country !== r.country) {
        flush();
        cur = emptyDraft(r.span.start);
      }
      cur.country = r.country;
      if (cur.city === null && r.cityCountry === r.country) {
        cur.city = name;
        cur.cityCountry = r.cityCountry;
      }
    } else if (r.cityCountry !== null || r.regions.length === 0) {
      // A city, known or not.
      if (cur.city === null) {
        cur.city = name;
        cur.cityCountry = r.cityCountry;
      } else if (r.cityCountry === null && cur.region === null) {
        cur.region = name;
      } else {
        flush();
        cur = { ...emptyDraft(r.span.start), city: name, cityCountry: r.cityCountry };
      }
    } else {
      // A region on its own ("California", "Massachusetts - Boston").
      const other = cur.country !== null && !r.regions[0]!.startsWith(`${cur.country}-`);
      if (cur.region !== null || cur.city !== null || other) {
        flush();
        cur = emptyDraft(r.span.start);
      }
      cur.region = r.regions[0]!;
      cur.regionText = name;
      cur.regionKnown = true;
    }
    cur.end = r.span.end;
    d = cur;
  }
  flush();
  if (countries > 0) {
    out.qualifiers.push(...areas, ...anywhere);
  } else {
    out.areas.push(...areas);
    out.anywhere ??= anywhere[0] ?? null;
  }
}

/** Separators between pieces. Hard ones (";", "/", "|", " or ") also end a place. */
const SEPARATOR = /[;|\n•/]| or |[,()[\]:>]|\s[-–—]|[-–—]\s/gi;
const HARD = /^[;|\n•/]$|^ or $/i;

/** A location field is short; past this it is not a place list, and reading it all only costs time. */
export const MAX_LOCATION_CHARS = 4000;

/** "N/A", "TBD": a location field that names nothing. */
function namesNothing(text: string): boolean {
  return isFiller(text.trim());
}

/**
 * Reads a board's location text as written: "London, UK", "Remote - EMEA", "San Francisco / New
 * York City" (Ashby), "Paris; Berlin" (Lever), "Bengaluru, Karnataka, India" (Workable),
 * "Hybrid - New York, NY". Every place, area and remote/office word keeps its own words from the
 * text, so a caller can quote them. Pure: no lookups beyond the hand-kept tables.
 */
export function parseLocation(location: string | null): ParsedLocation {
  const out: ParsedLocation = {
    places: [],
    areas: [],
    anywhere: null,
    qualifiers: [],
    workplace: [],
  };
  if (location === null || namesNothing(location)) return out;
  // Only the start is read: the longest of 328k real location texts is 1,840 characters.
  const text = location.slice(0, MAX_LOCATION_CHARS);
  let segment: Reading[] = [];
  let from = 0;
  const take = (to: number) => {
    let start = from;
    let end = to;
    while (start < end && /\s/.test(text[start]!)) start++;
    while (end > start && /\s/.test(text[end - 1]!)) end--;
    if (end > start) segment.push(...readPiece(text, start, end, out.workplace));
  };
  for (const m of text.matchAll(SEPARATOR)) {
    take(m.index);
    from = m.index + m[0].length;
    if (HARD.test(m[0])) {
      joinPieces(text, segment, out);
      segment = [];
    }
  }
  take(text.length);
  joinPieces(text, segment, out);
  return out;
}

/** The distinct countries of the places, in the order written. */
export function countriesOf(parsed: ParsedLocation): string[] {
  const codes: string[] = [];
  for (const place of parsed.places) {
    if (place.country !== null && !codes.includes(place.country)) codes.push(place.country);
  }
  return codes;
}
