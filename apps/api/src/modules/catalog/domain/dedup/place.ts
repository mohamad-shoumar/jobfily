import { capped } from '../text.js';
import { phraseSet, words } from './words.js';

/**
 * Where a job is, as one canonical string, so two postings of one opening get the same key.
 *
 * - A location text holds one or more locations, split on ";", "|", "/", newlines and " or ".
 * - Each location is split on " - " and ":" into parts, and each part on commas, brackets and
 *   " and "/" & " into segments. Work-mode words ("remote", "hybrid", "office", "in the") are
 *   dropped, and local or short names become one spelling ("UK" -> "united kingdom", "NYC" and
 *   "New York City" -> "new york"); a country glued in front of a name is peeled off
 *   ("GB-London").
 * - The town is the first segment that is not a country or a state, preferring one with a state
 *   next to it. So "London", "London, UK", "UK - London" and "London, England, United Kingdom"
 *   are all "london".
 * - A US state or Canadian province keeps same-named towns apart: "Columbus, OH" is
 *   "columbus oh", "Columbus, GA" is "columbus ga". It is read from the segment after the town,
 *   before it across a dash ("WA - Tacoma") or glued to it ("Austin TX"); a few big cities named
 *   alone get their usual one ("Austin" -> "austin tx"); a state alone is its code ("ca").
 * - Branches tell shops of one town apart, in brackets after the town: a street or brand before
 *   it ("39490 LBJ Fwy, Dallas, TX"), a place after a dash ("TGG - Fort Worth"), and bracketed
 *   text ("Pittsburgh PA (South Side)"). A region after a comma is not one ("Paris, Ile-de-France").
 * - With no town, the place is every country named ("Remote - US" -> "united states"); with no
 *   place at all, the work modes named ("Remote", "Worldwide" -> "remote"; "In-Office" ->
 *   "onsite"), else "".
 * - The key is the sorted set of the locations' places joined by ";".
 *
 * Why not a word-subset test ("London" inside "London, UK")? A database index
 * needs equality, so instead of checking whether one word set sits inside the other, each text is
 * reduced to one canonical form, its town. Measured on the 2026-11-28 fetch (328k postings), and
 * known limits, each a missed merge or a wrong merge inside one company and one title only:
 * - outside the US and Canada the country is not part of the place, so "Cambridge, UK" and
 *   "Cambridge" are one place, and so are León, Mexico and León, Nicaragua;
 * - a comma list of towns is read as its first town ("Berlin, London, Spain" -> "berlin");
 * - a country glued after a town is kept, because it is as often a brand ("Mapbox Germany"), so
 *   "London UK" is not "London";
 * - a town named alone without a usual state is not its state form ("Cambridge", "Cambridge, MA");
 * - a dash note after a town is a branch ("Bangalore - Engineering" is not "Bangalore").
 */

/** How you work, not where. */
const NOISE = phraseSet(
  'remote|remotely|hybrid|onsite|on|site|in|office|hq|headquarters|wfh|home|from|work|within|' +
    'flexible|anywhere|worldwide|global|globally|fully|distributed|based|the|only|first|friendly|' +
    'greater|metro|metropolitan|metropolitain|area|any|select|location|locations|open|to|field|' +
    'timezone|flex',
);

/** "a,b=c" pairs: a and b read as c. */
function pairs(list: string): Map<string, string> {
  return new Map(
    list.split('|').flatMap((entry) => {
      const [from = '', to = ''] = entry.split('=');
      return from.split(',').map((name): [string, string] => [name, to]);
    }),
  );
}

/** One spelling per place. */
const ALIASES = pairs(
  'uk,gb,great britain,england=united kingdom|us,usa,u s,united states of america=united states|' +
    'nyc,new york city=new york|sf=san francisco|bengaluru=bangalore|munchen=munich|wien=vienna|' +
    'lisboa=lisbon|warszawa=warsaw|koln=cologne|milano=milan|deutschland=germany|' +
    'can=canada|uae,ae=united arab emirates|ind=india|au=australia|es=spain|fr=france|it=italy|jp=japan|' +
    'br=brazil|mx=mexico|ie=ireland|se=sweden|ch=switzerland|at=austria|be=belgium|pl=poland|' +
    'pt=portugal|cz=czechia|ro=romania|nz=new zealand|za=south africa|kr=south korea|cn=china|' +
    'tw=taiwan|ph=philippines|dk=denmark|fi=finland|gr=greece|hu=hungary|ua=ukraine|tr=turkey|' +
    'cl=chile|pk=pakistan|eg=egypt|ng=nigeria|ke=kenya|bg=bulgaria|rs=serbia|hr=croatia|' +
    'ee=estonia|lv=latvia|lt=lithuania|si=slovenia|vn=vietnam',
);

/**
 * Countries and wider regions: a segment naming one only says which country a city is in.
 * City-states (Singapore, Hong Kong, Luxembourg, Monaco) are left out on purpose: they are the city.
 * Two-letter codes that are also US states (CA, DE, IN, ...) are not aliases above, so only the
 * name counts for those countries.
 */
const COUNTRIES = phraseSet(
  'united states|united kingdom|canada|mexico|guatemala|el salvador|honduras|nicaragua|' +
    'costa rica|panama|cuba|dominican republic|puerto rico|jamaica|colombia|venezuela|ecuador|' +
    'peru|bolivia|brazil|paraguay|uruguay|argentina|chile|' +
    'germany|france|spain|portugal|italy|netherlands|belgium|switzerland|austria|ireland|' +
    'iceland|poland|czech republic|czechia|slovakia|slovenia|romania|moldova|hungary|greece|' +
    'cyprus|malta|turkey|ukraine|belarus|russia|sweden|norway|denmark|finland|estonia|latvia|' +
    'lithuania|croatia|serbia|bosnia|montenegro|albania|north macedonia|kosovo|bulgaria|' +
    'georgia|armenia|azerbaijan|kazakhstan|uzbekistan|' +
    'israel|lebanon|jordan|syria|iraq|iran|saudi arabia|united arab emirates|qatar|kuwait|' +
    'bahrain|oman|yemen|egypt|morocco|algeria|tunisia|libya|nigeria|ghana|kenya|ethiopia|' +
    'uganda|tanzania|rwanda|senegal|ivory coast|cameroon|south africa|' +
    'india|pakistan|bangladesh|sri lanka|nepal|china|japan|south korea|korea|taiwan|mongolia|' +
    'philippines|vietnam|indonesia|malaysia|thailand|cambodia|myanmar|australia|new zealand|' +
    'europe|emea|apac|latam|americas|north america|south america|central america|latin america|' +
    'asia|africa|middle east|mena|eu|dach|nordics|benelux',
);

/**
 * US states and Canadian provinces by name, to their code. The codes "de", "in" and "nl" are
 * left out: after a city they are more often Germany, India and the Netherlands ("Berlin, DE").
 */
const STATE_NAMES = pairs(
  'alabama=al|alaska=ak|arizona=az|arkansas=ar|california=ca|colorado=co|connecticut=ct|' +
    'delaware=de|florida=fl|georgia=ga|hawaii=hi|idaho=id|illinois=il|indiana=in|iowa=ia|' +
    'kansas=ks|kentucky=ky|louisiana=la|maine=me|maryland=md|massachusetts=ma|michigan=mi|' +
    'minnesota=mn|mississippi=ms|missouri=mo|montana=mt|nebraska=ne|nevada=nv|new hampshire=nh|' +
    'new jersey=nj|new mexico=nm|new york=ny|north carolina=nc|north dakota=nd|ohio=oh|' +
    'oklahoma=ok|oregon=or|pennsylvania=pa|rhode island=ri|south carolina=sc|south dakota=sd|' +
    'tennessee=tn|texas=tx|utah=ut|vermont=vt|virginia=va|washington=wa|west virginia=wv|' +
    'wisconsin=wi|wyoming=wy|district of columbia,d c=dc|ontario=on|quebec=qc|' +
    'british columbia=bc|alberta=ab|manitoba=mb|saskatchewan=sk|nova scotia=ns|new brunswick=nb|' +
    'newfoundland=nl|prince edward island=pe',
);
const COUNTRY_CODES = phraseSet('de|in|nl');
const STATE_CODES = new Set([...STATE_NAMES.values()].filter((code) => !COUNTRY_CODES.has(code)));

function stateOf(name: string): string | undefined {
  return STATE_NAMES.get(name) ?? (STATE_CODES.has(name) ? name : undefined);
}

/** The state a big city named alone is in: "Austin" is "Austin, TX". */
const USUAL_STATE = pairs(
  'new york=ny|san francisco,los angeles,san jose,palo alto,sunnyvale=ca|chicago=il|austin=tx|' +
    'boston=ma|atlanta=ga|seattle=wa|toronto=on|montreal=qc',
);

const US_CANADA = phraseSet('united states|canada');

/** Words that make one name with a country or state next to them: "Mexico City", "Baja California". */
const PART_OF_NAME = phraseSet('city|baja');

/**
 * The most location-text characters read; the rest is cut. The longest real location text in the
 * 2026-11-28 fetch (325,342 postings) is 1,840 characters (a Greenhouse list of branches).
 */
export const MAX_LOCATION_CHARS = 10_000;

/**
 * The most words of one segment read as a place; the rest are dropped. The longest segment in the
 * 2026-11-28 fetch, location texts and bracketed title text, is 36 words. Reading a segment tries
 * every prefix of it as a country and every suffix as a state, which is quadratic in its words.
 */
const MAX_PLACE_WORDS = 100;

const LOCATION_MARK = /[;|/\n]/;
const SPACE = /\s/;

/**
 * A location text's locations: split on ";", "|", "/", a newline, and "or" with spaces around it.
 * The same pieces as `text.split(/[;|/\n]|\s+or\s+/)`, in linear time: that regex rescans a long
 * run of spaces from each of its spaces, so here each run is measured once.
 */
function splitLocations(text: string): string[] {
  const locations: string[] = [];
  let start = 0;
  let i = 0;
  let runEnd = -1;
  while (i < text.length) {
    const char = text[i] ?? '';
    if (LOCATION_MARK.test(char)) {
      locations.push(text.slice(start, i));
      start = ++i;
      continue;
    }
    if (SPACE.test(char)) {
      if (runEnd < i) {
        runEnd = i;
        while (runEnd < text.length && SPACE.test(text[runEnd] ?? '')) runEnd++;
      }
      if (text.startsWith('or', runEnd) && SPACE.test(text[runEnd + 2] ?? '')) {
        let end = runEnd + 2;
        while (end < text.length && SPACE.test(text[end] ?? '')) end++;
        locations.push(text.slice(start, i));
        start = i = end;
        continue;
      }
    }
    i++;
  }
  locations.push(text.slice(start));
  return locations;
}
/** " - " and ":" separate a prefix from a place ("Flex - London"); commas a place from its region. */
const DASHES = /:|\s[-–—]|[-–—]\s/;
const COMMAS = /[,()[\]]|\s(?:and|&)\s/;

/** With no place named, how the job is worked still tells openings apart. */
const MODES = pairs(
  'remote,remotely,anywhere,worldwide,global,globally,distributed,wfh=remote|hybrid,flexible,flex=hybrid|' +
    'onsite,site,office=onsite',
);

/** One spelling of a place name: "nyc" and "new york city" are "new york", "uk" is "united kingdom". */
export function spelled(name: string): string {
  return ALIASES.get(name) ?? name;
}

function isCountry(name: string): boolean {
  return COUNTRIES.has(spelled(name));
}

/**
 * A segment's words as a place name, with a country glued in front peeled off ("GB-London",
 * "India-Bangalore"). A country glued after a name stays: it is as often a brand ("Mapbox
 * Germany") as a town ("London UK").
 */
function canonical(segment: string[]): string {
  for (let i = 1; i < segment.length; i++) {
    if (isCountry(segment.slice(0, i).join(' ')) && !PART_OF_NAME.has(segment[i] ?? '')) {
      return canonical(segment.slice(i));
    }
  }
  return spelled(segment.join(' '));
}

/** One segment: its place name, and the state it is or carries. */
interface Segment {
  name: string;
  country: boolean;
  state: string | undefined;
  /** The whole segment is a state ("CA", "Ontario"), not a town with one. */
  stateOnly: boolean;
  /** Which dash-separated part of the location it is in. */
  group: number;
}

function readSegment(raw: string[], group: number): Segment | undefined {
  const named = stateOf(raw.join(' '));
  if (named !== undefined) {
    return { name: raw.join(' '), country: false, state: named, stateOnly: true, group };
  }
  for (const size of [2, 1]) {
    const glued = stateOf(raw.slice(-size).join(' '));
    const head = raw.slice(0, -size);
    const town =
      glued === undefined || PART_OF_NAME.has(head.at(-1) ?? '')
        ? undefined
        : readSegment(head, group);
    if (town !== undefined) return { ...town, state: glued, stateOnly: false };
  }
  const kept = raw.filter((word) => !NOISE.has(word));
  if (kept.length === 0) return undefined;
  const name = canonical(kept);
  const state = stateOf(kept.join(' '));
  return { name, country: COUNTRIES.has(name), state, stateOnly: state !== undefined, group };
}

function segmentsOf(location: string): Segment[] {
  return location
    .split(DASHES)
    .flatMap((part, group) =>
      part
        .split(COMMAS)
        .map((segment) => readSegment(words(segment).slice(0, MAX_PLACE_WORDS), group)),
    )
    .filter((segment) => segment !== undefined);
}

/** A place name that is not a country or a state: a town, a street, a shop. */
function isLocal(segment: Segment): boolean {
  return !segment.country && !segment.stateOnly;
}

function branch(segment: Segment): string {
  return `(${segment.name})`;
}

const BRACKETED = /\(([^()]*)\)/g;

/**
 * Which segment is a location's town, -1 when it names none. A country name followed by a state is
 * a town ("Peru, Indiana"), and a town with a state next to it beats a name in front of it ("Action
 * Garage Doors - McCall, ID").
 */
function townAt(segments: Segment[]): number {
  const towns = segments.flatMap((segment, i) =>
    isLocal(segment) ||
    (!segment.stateOnly && !US_CANADA.has(segment.name) && segments[i + 1]?.stateOnly)
      ? [i]
      : [],
  );
  return (
    towns.find((i) => segments[i]?.state !== undefined || segments[i + 1]?.stateOnly) ??
    towns[0] ??
    -1
  );
}

/** The town (with its state) a location's segments name, or undefined when they name only countries. */
function placeOf(segments: Segment[]): string | undefined {
  const at = townAt(segments);
  const town = segments[at];
  if (town !== undefined) {
    // A state right after the town, or before it across a dash ("WA - Tacoma").
    const before = segments[at - 1];
    const near = [segments[at + 1], before?.group === town.group ? undefined : before].find(
      (segment) => segment?.stateOnly,
    );
    const inUsCanada = segments.every((s) => !s.country || US_CANADA.has(s.name));
    const state =
      town.state ?? near?.state ?? (inUsCanada ? USUAL_STATE.get(town.name) : undefined);
    // A street, shop or brand before the town is a branch ("39490 LBJ Fwy, Dallas, TX"), and so
    // is a place after a dash ("TGG - Fort Worth"); a region after a comma is not ("Paris,
    // Île-de-France").
    const branches = segments
      .filter((s, i) => isLocal(s) && (i < at || s.group > town.group))
      .map(branch);
    return [state === undefined ? town.name : `${town.name} ${state}`, ...branches].join(' ');
  }
  // No town, only states: "New York, NY", "Washington, DC", "California".
  const first = segments.findIndex((segment) => segment.stateOnly);
  const named = segments[first];
  if (named === undefined) return undefined;
  const next = segments[first + 1];
  const state = next?.stateOnly ? next.state : USUAL_STATE.get(named.name);
  return state === undefined ? named.state : `${named.name} ${state}`;
}

/**
 * One location's places. Bracketed text after a town is a branch of it ("Pittsburgh PA (South
 * Side)"); with no town outside the brackets, the brackets are read as the place ("Hybrid (London)").
 */
function placesOf(location: string): string[] {
  const outside = segmentsOf(location.replace(BRACKETED, ','));
  const inside = [...location.matchAll(BRACKETED)].flatMap((match) => segmentsOf(match[1] ?? ''));
  const place = placeOf(outside);
  if (place !== undefined) {
    const branches = inside.filter(isLocal).map(branch);
    return [[place, ...branches].join(' ')];
  }
  const all = [...outside, ...inside];
  return [placeOf(all) ?? all.map((segment) => segment.name)].flat();
}

/** The location text as read: at most MAX_LOCATION_CHARS characters. */
function read(text: string | null): string {
  return capped(text ?? '', MAX_LOCATION_CHARS);
}

function locationsOf(text: string | null): string[] {
  return splitLocations(read(text).toLowerCase());
}

/** Every place a location text names, states and countries included: what a title's "(London)" is checked against. */
export function placeNames(locationText: string | null): Set<string> {
  return new Set(
    locationsOf(locationText)
      .flatMap(segmentsOf)
      .flatMap((segment) =>
        segment.stateOnly ? [segment.state ?? ''] : [segment.name, segment.state ?? ''],
      )
      .filter(Boolean),
  );
}

/**
 * The place part of the dedup key: sorted places joined by ";". With no place named, the work
 * modes the text names ("remote", "hybrid", "onsite"), or "" when it names none.
 */
export function placeKey(locationText: string | null): string {
  const places = locationsOf(locationText).flatMap(placesOf);
  const modes = words(read(locationText)).flatMap((word) => MODES.get(word) ?? []);
  return [...new Set(places.length > 0 ? places : modes)].sort().join(';');
}

/**
 * One location's own place, as a bare name with no state or branch, so it can be looked for in
 * text: its town ("Sioux Center, IA" -> "sioux center"), else its state ("New York, NY" -> "new
 * york"), else its countries ("Remote - US" -> "united states"). Read as placesOf reads it.
 */
function townsOf(location: string): string[] {
  const outside = segmentsOf(location.replace(BRACKETED, ','));
  const all = [
    ...outside,
    ...[...location.matchAll(BRACKETED)].flatMap((match) => segmentsOf(match[1] ?? '')),
  ];
  for (const segments of [outside, all]) {
    const town = segments[townAt(segments)];
    if (town !== undefined) return [town.name];
  }
  const state = all.find((segment) => segment.stateOnly);
  return state === undefined ? all.map((segment) => segment.name) : [state.name];
}

/**
 * Where a posting is listed, one bare name per place its key holds (see townsOf), sorted: "Sioux
 * Falls, SD" -> ["sioux falls"]; "Remote - US" -> ["united states"]; "Remote" -> [].
 */
export function placeTowns(locationText: string | null): string[] {
  return [...new Set(locationsOf(locationText).flatMap(townsOf))].sort();
}

/**
 * Every place a location text names as a place to work, sorted: each location's towns, streets
 * and branches, or its own place when it names none of those. A comma list of towns is all of
 * them ("Asheville, Charlotte, Raleigh" -> all three, though its key reads only the first); a
 * country after a town is where the town is, not another place ("Cambridge, UK" -> ["cambridge"]).
 */
export function placeMentions(locationText: string | null): string[] {
  const named = locationsOf(locationText).flatMap((location) => {
    const local = segmentsOf(location)
      .filter(isLocal)
      .map((segment) => segment.name);
    return local.length > 0 ? local : townsOf(location);
  });
  return [...new Set(named)].sort();
}
