import { describe, expect, it } from 'vitest';
import { placeKey, placeMentions, placeNames, placeTowns, spelled } from './place.js';

// Every location text below is quoted from a real posting in the 2026-11-28 fetch
// (a 2026-11-28 fetch of public boards, not in the repo); the board is named where it matters.

function sameKey(texts: (string | null)[]): void {
  const keys = new Set(texts.map(placeKey));
  expect([...keys], texts.join(' | ')).toHaveLength(1);
}

describe('placeKey', () => {
  it('reads every common spelling of London as one place', () => {
    sameKey([
      'London',
      'London, UK',
      'London, United Kingdom',
      'London, England',
      'London, England, United Kingdom',
      'London, Greater London, England, United Kingdom',
      'UK - London',
      'United Kingdom - London',
      'UK, London',
      'GB-London',
      'London (GB)',
      'London (hybrid)',
      'London Hybrid',
      'London - Hybrid',
      'London Office',
      'UK - HQ - London',
      'London Metropolitain Area',
      'London - Remote in the UK', // bluefishai
      'Flex - London, United Kingdom', // hubspotjobs: Flex is how, not where
      'London (hybrid), United Kingdom', // the brief's example; not in the fetch
    ]);
    expect(placeKey('London, UK')).toBe('london');
  });

  it('gives London and Berlin different places', () => {
    expect(placeKey('London, UK')).not.toBe(placeKey('Berlin, Germany'));
    expect(placeKey('Berlin, Remote in Germany')).toBe('berlin'); // bluefishai
  });

  it('reads New York, NY and New York City as one place: one city, two spellings', () => {
    sameKey([
      'New York, NY',
      'New York City',
      'New York',
      'New York, New York',
      'New York, New York, United States',
      'New York City, NY',
      'NYC',
    ]);
    expect(placeKey('New York City')).toBe('new york ny');
    expect(placeKey('New York City Metropolitan Area')).toBe('new york ny'); // provectus
  });

  it('keeps the state of a US or Canadian town: same-named towns are different places', () => {
    // Real multi-location chains in the fetch post one title in many same-named towns.
    expect(placeKey('Columbus, OH')).not.toBe(placeKey('Columbus, GA')); // boxlunch
    expect(placeKey('Richmond, Virginia, United States')).not.toBe(
      placeKey('Richmond, Texas, United States'),
    ); // bestversionmedia
    expect(placeKey('Richmond, BC, Canada')).toBe('richmond bc'); // bestversionmedia
    expect(placeKey('Vancouver, Washington, United States')).not.toBe(
      placeKey('Vancouver, British Columbia, Canada'),
    );
    expect(placeKey('Las Vegas, NV')).toBe(placeKey('Las Vegas, Nevada')); // housebuyersofamerica
    expect(placeKey('Pittsburgh PA')).toBe('pittsburgh pa'); // insomniacookies
    expect(placeKey('Austin,Texas')).toBe('austin tx'); // blueskytelepsych
    expect(placeKey('Indianapolis, IN')).toBe('indianapolis'); // "IN" is also India's code
    expect(placeKey('Toronto, ON')).toBe(placeKey('Toronto, Ontario, Canada'));
    expect(placeKey('Ontario, CA')).toBe('ontario ca');
    expect(placeKey('London, On')).toBe('london on'); // lasenza: London, Ontario, not London, UK
  });

  it('gives a big city named alone its usual state, so "Austin" is "Austin, TX"', () => {
    sameKey(['San Francisco', 'San Francisco, CA', 'San Francisco, California', 'SF']);
    sameKey(['Austin', 'Austin, TX', 'Austin, Texas, United States']);
    sameKey(['Toronto', 'Toronto, ON', 'Toronto, Ontario, Canada']);
    expect(placeKey('Cambridge')).not.toBe(placeKey('Cambridge, MA')); // no usual state: kept apart
    expect(placeKey('San Jose, Costa Rica')).toBe('san jose'); // another country: no US state
  });

  it('reads a state named alone as its code', () => {
    sameKey(['California', 'Remote - CA', 'California, United States']);
    expect(placeKey('Texas')).toBe('tx');
    expect(placeKey('Washington')).toBe('wa');
  });

  it('keeps a city whose first word is a country or whose last word is one', () => {
    expect(placeKey('Mexico City, Mexico (Hybrid)')).toBe('mexico city'); // mixpanel
    expect(placeKey('Mexico City')).toBe('mexico city'); // adyen
    expect(placeKey('New Mexico')).toBe('nm'); // chowbus: the state, not "new" in Mexico
    expect(placeKey('Albuquerque, New Mexico, United States')).toBe('albuquerque nm');
  });

  it('gives every bare remote text the same place, "remote"', () => {
    sameKey([
      'Remote',
      'Worldwide',
      'Worldwide - remote', // verve
      'Remote (Worldwide)', // iftother
      'Anywhere',
      'Distributed', // cloudflare
    ]);
    expect(placeKey('Remote')).toBe('remote');
  });

  it('with no place named, keeps the work mode: on-site, hybrid and remote are different openings', () => {
    // guidelighthealth posts "Per Diem Clinical Therapist" as "Onsite" and as "Remote";
    // cloudflare posts one title as "Hybrid" and as "In-Office".
    expect(placeKey('Onsite')).toBe('onsite');
    expect(placeKey('In-Office')).toBe('onsite');
    expect(placeKey('Hybrid')).toBe('hybrid');
    expect(placeKey('Remote/Hybrid')).toBe('hybrid;remote');
    expect(placeKey('')).toBe('');
    expect(placeKey(null)).toBe('');
    expect(placeKey('London (hybrid)')).toBe('london'); // a named place wins over the mode
  });

  it('keeps a country named next to remote, so "Remote - India" is not "Remote"', () => {
    expect(placeKey('Remote - India')).toBe('india');
    expect(placeKey('Remote - India')).not.toBe(placeKey('Remote'));
  });

  it('reads every spelling of remote in the United States as one place, not as bare remote', () => {
    sameKey([
      'Remote - US',
      'Remote - USA',
      'Remote - United States',
      'United States - Remote',
      'United States (Remote)',
      'Remote, United States',
      'Remote, US',
      'US Remote',
      'Remote US',
      'US - Remote',
      'Remote, USA',
      'United States',
      'Remote (US)', // capitaltg
      'Anywhere in the United States', // greenhouse
    ]);
    expect(placeKey('Remote - US')).toBe('united states');
  });

  it('reads the English and local names of a city as one place', () => {
    expect(placeKey('Wien')).toBe(placeKey('Vienna'));
    expect(placeKey('Bengaluru, Karnataka, India')).toBe(placeKey('Bangalore'));
    expect(placeKey('Warszawa, Masovian Voivodeship, Poland')).toBe(placeKey('Warsaw, Poland'));
    expect(placeKey('München, Bayern, Germany')).toBe(placeKey('Munich, Germany')); // c3iot
    expect(placeKey('Milano')).toBe('milan');
    expect(placeKey('Köln')).toBe('cologne');
    expect(placeKey('Deutschland')).toBe(placeKey('Germany'));
  });

  it('reads the three spellings of Washington, DC as one place', () => {
    expect(placeKey('Washington, DC')).toBe('washington dc');
    sameKey([
      'Washington, DC',
      'Washington, D.C.',
      'Washington, District of Columbia, United States',
      'Remote - Washington DC', // rubrik
      'Washington D.C', // world4822stri986des
    ]);
  });

  it('keeps a city-state as itself, never a district of it', () => {
    sameKey(['Singapore', 'Singapore, Singapore', 'Singapore, Central, Singapore']); // xtxmarketstechnologies
    expect(placeKey('Singapore')).toBe('singapore');
  });

  it('takes the city, not its state or country', () => {
    expect(placeKey('Herndon, VA (US)')).toBe('herndon va'); // edgeconnex
    expect(placeKey('Paris, Île-de-France, France')).toBe('paris'); // workable
  });

  it('keeps every country of a list that names no city', () => {
    expect(placeKey('Remote, Canada, USA')).toBe('canada;united states'); // velora
    expect(placeKey('Remote-US, Canada, Germany and Norway')).toBe(
      'canada;germany;norway;united states',
    ); // enchargeai36
  });

  it('keys several locations as a sorted set, so their order does not matter', () => {
    const text = 'Copenhagen, Denmark; Lisboa, Portugal; London, United Kingdom';
    expect(placeKey(text)).toBe('copenhagen;lisbon;london');
    // novafounders' text, reordered:
    expect(placeKey('London, United Kingdom; Copenhagen, Denmark; Lisboa, Portugal')).toBe(
      placeKey(text),
    );
    expect(placeKey('Cardiff, London or Remote (UK)')).toBe('cardiff;united kingdom');
    expect(placeKey('Munich / Remote')).toBe('munich'); // apaleo
    expect(placeKey('Berlin | Hybrid; Munich | Hybrid')).toBe('berlin;munich'); // constellrgmbh
    expect(
      placeKey('Hemel Hempstead, England, United Kingdom; Hybrid (London); Hybrid (York)'),
    ).toBe('hemel hempstead;london;york'); // boxxe
    expect(placeKey('Remote/Hybrid- San Francisco, CA or Washington DC')).toBe(
      'san francisco ca;washington dc',
    ); // acluinternships
  });

  it('names each place once', () => {
    expect(placeKey('Seoul; Seoul, South Korea')).toBe('seoul');
    expect(placeKey('Sydney, New South Wales, Australia; Sydney, New South Wales, Australia')).toBe(
      'sydney',
    );
  });

  it('does not merge a multi-city posting with one of its cities', () => {
    // nebius: the same title, one posting in three places, one in London only.
    expect(placeKey('Amsterdam, Netherlands; Berlin, Germany; Israel; Remote - Europe')).toBe(
      'amsterdam;berlin;europe;israel',
    );
  });

  it('never takes a country code or a filler phrase for the city', () => {
    // Each pair was one key before: the "city" was the code or the filler.
    expect(placeKey('Remote - US: Select locations')).not.toBe(
      placeKey('Remote - Canada: Select locations'),
    ); // dropbox
    expect(placeKey('Any location, Canada')).toBe('canada'); // coalition
    expect(placeKey('Slovakia - Kosice')).not.toBe(placeKey('Slovakia - Bratislava')); // capco
    expect(placeKey('ES - Barcelona, Spain')).toBe('barcelona'); // scopely
    expect(placeKey('ES - Spain')).toBe('spain'); // scopely
    expect(placeKey('AU: Melbourne: (260 Burwood Rd)')).not.toBe(
      placeKey('AU: Sydney (45 Clarence St)'),
    ); // xero
    expect(placeKey('Mumbai, IND')).toBe(placeKey('mumbai')); // connectwise
    expect(placeKey('Remote, UAE Timezone')).not.toBe(placeKey('United States Timezone')); // wand ai
  });

  it('keeps a bracketed branch after the city: one chain, two shops', () => {
    // insomniacookies posts "Cookie Delivery Driver" for each shop of a city.
    expect(placeKey('Pittsburgh PA (South Side)')).toBe('pittsburgh pa (south side)');
    expect(placeKey('Pittsburgh PA (South Side)')).not.toBe(placeKey('Pittsburgh PA (Oakland)'));
    expect(placeKey('Denver, CO (South)')).not.toBe(placeKey('Denver, CO (Advanced Solutions)')); // equipmentsharecom
    // A bracket holding only a work mode, a country or a state is no branch.
    expect(placeKey('Herndon, VA (US)')).toBe('herndon va'); // edgeconnex
    expect(placeKey('Boston, MA (Hybrid)')).toBe('boston ma');
  });

  it('takes the town next to a state over a name in front of it', () => {
    expect(placeKey('WA - Tacoma')).toBe('tacoma wa'); // kyopositions writes the state first
    expect(placeKey('WA - Tacoma')).not.toBe(placeKey('WA - Tukwila'));
    expect(placeKey('Action Garage Doors - McCall, ID')).not.toBe(
      placeKey('Action Garage Doors - Meridian, ID'),
    );
    expect(placeKey('CAN - Toronto, ON')).toBe(placeKey('Toronto')); // monsterenergy
    expect(placeKey('Washington DC, VA')).toBe('washington dc'); // svetness
  });

  it('keeps a street, shop or brand written before the town', () => {
    // plscareers posts "Shift Supervisor" per store address; these merged when only the town counted.
    expect(placeKey('39490 LBJ Fwy, Dallas, TX')).not.toBe(
      placeKey('3423 W. Camp Wisdom Rd., Dallas, TX'),
    );
    expect(placeKey('Action Garage Doors - McCall, ID')).toBe('mccall id (action garage doors)'); // guildgaragegroup
    expect(placeKey('Registered Behavioral Therapist- Baldwin NY')).toBe(
      'baldwin ny (registered behavioral therapist)',
    );
    expect(placeKey('Field Based - Denver, Salt Lake City')).not.toBe(
      placeKey('Field Based - Houston, Temple'),
    ); // "Field Based" is how, not where
  });

  it('reads a country name followed by a state as a town', () => {
    // mcclureoilcorporation: "Retail General Manager" in two Indiana towns.
    expect(placeKey('Lebanon, Indiana')).toBe('lebanon in');
    expect(placeKey('Lebanon, Indiana')).not.toBe(placeKey('Peru, Indiana'));
  });

  it('keeps the place after a brand and a dash', () => {
    expect(placeKey('Flex - London, United Kingdom')).not.toBe(placeKey('Flex - Dublin, Ireland')); // flex
    expect(placeKey('TGG - Fort Worth')).not.toBe(placeKey('TGG - Nashville')); // guntergroup
    expect(placeKey('Gilbert, AZ: Val Vista & Pecos')).not.toBe(placeKey('Gilbert, AZ: Higley Rd')); // eosfitness
    expect(placeKey('London - Remote in the UK')).toBe('london'); // a country after the dash is no branch
    expect(placeKey('Paris, Île-de-France, France')).toBe('paris'); // a region after a comma is ignored
  });

  it('keeps a country glued after a name: it is often a brand, not a town', () => {
    // ashby/mapbox posts one engineering title as "Mapbox Germany", "Mapbox UK", "Mapbox Poland".
    expect(placeKey('Mapbox Germany')).not.toBe(placeKey('Mapbox UK'));
    expect(placeKey('PALO IT Mexico')).not.toBe(placeKey('PALO IT Brazil')); // palo-it
    expect(placeKey('Mexico City, Ciudad de México, Mexico')).toBe('mexico city'); // ebanx
    // The price: "London UK" (21 postings) is not "London". A comma or dash still is.
    expect(placeKey('London UK')).toBe('london uk');
  });

  it('reads a state before a town only across a dash, never inside a comma list', () => {
    expect(placeKey('New York, San Francisco, Chicago, Seattle')).toBe('san francisco ca'); // stripe
    expect(placeKey('SF, NYC')).toBe('san francisco ca');
  });

  it('keeps names that start with a country or end with a state', () => {
    expect(placeKey('Panama City Beach, FL')).toBe('panama city beach fl'); // svetness
    expect(placeKey('Panama City Beach, FL')).not.toBe(placeKey('Panama City, FL'));
    expect(
      placeKey(
        'Mexico City, Ciudad de México, Mexico; Monterrey, Nuevo León, Mexico; Tijuana, Baja California, Mexico',
      ),
    ).toBe('mexico city;monterrey;tijuana'); // cognite
    expect(placeKey('Remote U.S.')).toBe(placeKey('Remote - US')); // motional
  });

  it('reads the first city of a comma list (a known limit: "Berlin, London" is Berlin)', () => {
    expect(placeKey('Berlin, London, Spain, Italy')).toBe('berlin');
  });
});

describe('placeNames', () => {
  it('lists every place a location text names, state and country included', () => {
    expect([...placeNames('Herndon, VA (US)')].sort()).toEqual(['herndon', 'united states', 'va']);
    expect([...placeNames('Austin TX')].sort()).toEqual(['austin', 'tx']);
    expect([...placeNames('London, England, United Kingdom')].sort()).toEqual([
      'london',
      'united kingdom',
    ]);
    expect([...placeNames('Remote')]).toEqual([]);
    expect([...placeNames(null)]).toEqual([]);
  });
});

describe('placeKey: where one location ends and the next begins', () => {
  it('"or" between spaces separates two locations, however many spaces (alnylampharmaceuticals)', () => {
    expect(placeKey('Cambridge, MA  or Philadelphia, PA ')).toBe('cambridge ma;philadelphia pa');
  });

  it('"or" at the start of a word is part of the name, not a separator', () => {
    expect(placeKey('Orlando, FL')).toBe('orlando fl'); // 3mgroofing
    expect(placeKey('Remote or Orlando, FL')).toBe('orlando fl');
  });

  it('a newline before " or " ends one location and the " or " the next (no real example)', () => {
    expect(placeKey('Berlin\n or London')).toBe('berlin;london');
    expect(placeKey('Paris or\nLyon')).toBe('lyon;paris');
  });

  it('a trailing " or" with nothing after it is part of the text (no real example)', () => {
    expect(placeKey('London or')).toBe('london or');
  });
});

describe('placeTowns: each place a key holds, as a bare name to look for in text', () => {
  it('a town, without its state or country', () => {
    expect(placeTowns('Sioux Center, IA')).toEqual(['sioux center']); // interstates
    expect(placeTowns('Brno, South Moravian, Czech Republic')).toEqual(['brno']); // sentinellabs
    expect(placeTowns('London, England, United Kingdom')).toEqual(['london']);
    expect(placeTowns('New York City')).toEqual(['new york']);
    expect(placeTowns('WA - Tacoma')).toEqual(['tacoma']);
  });

  it('the town the key reads, not a branch or a list after it', () => {
    expect(placeTowns('Charlotte, NC - Ballantyne')).toEqual(['charlotte']); // esri
    expect(placeTowns('Pittsburgh PA (South Side)')).toEqual(['pittsburgh']);
    expect(placeTowns('Asheville, Charlotte, Greensboro')).toEqual(['asheville']); // ls3p
  });

  it('a state when there is no town, else the countries, else nothing', () => {
    expect(placeTowns('New York, NY')).toEqual(['new york']);
    expect(placeTowns('Washington, District of Columbia, United States')).toEqual(['washington']);
    expect(placeTowns('Remote - US')).toEqual(['united states']);
    expect(placeTowns('Hybrid (London)')).toEqual(['london']);
    expect(placeTowns('Remote')).toEqual([]);
    expect(placeTowns(null)).toEqual([]);
  });

  it('one per location, sorted, each once', () => {
    expect(placeTowns('Seattle / Boston; Seattle, WA')).toEqual(['boston', 'seattle']);
  });
});

describe('placeMentions: every place a location text names to work in', () => {
  it('every town of a comma list, though the key reads only the first (ls3p)', () => {
    expect(placeMentions('Asheville, Charlotte, Raleigh, Charlotte')).toEqual([
      'asheville',
      'charlotte',
      'raleigh',
    ]);
  });

  it('a country or state after a town is where the town is, not a place of its own', () => {
    expect(placeMentions('Cambridge, UK')).toEqual(['cambridge']);
    expect(placeMentions('Sioux Falls, SD')).toEqual(['sioux falls']);
  });

  it('with no town, its own place', () => {
    expect(placeMentions('Remote - US / Canada')).toEqual(['canada', 'united states']);
    expect(placeMentions('New York, NY')).toEqual(['new york']);
    expect(placeMentions('Remote')).toEqual([]);
  });

  it('branches and bracketed places are named too', () => {
    expect(placeMentions('Prague (Karlin) / Brno')).toEqual(['brno', 'karlin', 'prague']);
  });
});

describe('spelled: one spelling per place name', () => {
  it('reads local and short names as the key does', () => {
    expect(spelled('nyc')).toBe('new york');
    expect(spelled('new york city')).toBe('new york');
    expect(spelled('bengaluru')).toBe('bangalore');
    expect(spelled('uk')).toBe('united kingdom');
    expect(spelled('berlin')).toBe('berlin');
  });
});
