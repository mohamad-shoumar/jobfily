import { plain } from './dom';

/**
 * Picks the user's city from the list a form's city search shows: "London, England, United Kingdom",
 * "London, Greater London, England, GBR", "New York, NY, USA".
 */

/** Each country's two letters (ISO 3166-1 alpha-2) followed by its three (alpha-3). */
const COUNTRIES = `
  ADAND AEARE AFAFG AGATG AIAIA ALALB AMARM AOAGO AQATA ARARG ASASM ATAUT AUAUS AWABW AXALA
  AZAZE BABIH BBBRB BDBGD BEBEL BFBFA BGBGR BHBHR BIBDI BJBEN BLBLM BMBMU BNBRN BOBOL BQBES
  BRBRA BSBHS BTBTN BVBVT BWBWA BYBLR BZBLZ CACAN CCCCK CDCOD CFCAF CGCOG CHCHE CICIV CKCOK
  CLCHL CMCMR CNCHN COCOL CRCRI CUCUB CVCPV CWCUW CXCXR CYCYP CZCZE DEDEU DJDJI DKDNK DMDMA
  DODOM DZDZA ECECU EEEST EGEGY EHESH ERERI ESESP ETETH FIFIN FJFJI FKFLK FMFSM FOFRO FRFRA
  GAGAB GBGBR GDGRD GEGEO GFGUF GGGGY GHGHA GIGIB GLGRL GMGMB GNGIN GPGLP GQGNQ GRGRC GSSGS
  GTGTM GUGUM GWGNB GYGUY HKHKG HMHMD HNHND HRHRV HTHTI HUHUN IDIDN IEIRL ILISR IMIMN ININD
  IOIOT IQIRQ IRIRN ISISL ITITA JEJEY JMJAM JOJOR JPJPN KEKEN KGKGZ KHKHM KIKIR KMCOM KNKNA
  KPPRK KRKOR KWKWT KYCYM KZKAZ LALAO LBLBN LCLCA LILIE LKLKA LRLBR LSLSO LTLTU LULUX LVLVA
  LYLBY MAMAR MCMCO MDMDA MEMNE MFMAF MGMDG MHMHL MKMKD MLMLI MMMMR MNMNG MOMAC MPMNP MQMTQ
  MRMRT MSMSR MTMLT MUMUS MVMDV MWMWI MXMEX MYMYS MZMOZ NANAM NCNCL NENER NFNFK NGNGA NINIC
  NLNLD NONOR NPNPL NRNRU NUNIU NZNZL OMOMN PAPAN PEPER PFPYF PGPNG PHPHL PKPAK PLPOL PMSPM
  PNPCN PRPRI PSPSE PTPRT PWPLW PYPRY QAQAT REREU ROROU RSSRB RURUS RWRWA SASAU SBSLB SCSYC
  SDSDN SESWE SGSGP SHSHN SISVN SJSJM SKSVK SLSLE SMSMR SNSEN SOSOM SRSUR SSSSD STSTP SVSLV
  SXSXM SYSYR SZSWZ TCTCA TDTCD TFATF TGTGO THTHA TJTJK TKTKL TLTLS TMTKM TNTUN TOTON TRTUR
  TTTTO TVTUV TWTWN TZTZA UAUKR UGUGA UMUMI USUSA UYURY UZUZB VAVAT VCVCT VEVEN VGVGB VIVIR
  VNVNM VUVUT WFWLF WSWSM XKXKX YEYEM YTMYT ZAZAF ZMZMB ZWZWE`;
const THREE_TO_TWO = new Map(
  COUNTRIES.trim()
    .split(/\s+/)
    .map((pair) => [pair.slice(2).toLowerCase(), pair.slice(0, 2)]),
);

/** Names that differ from the ones Chrome knows. */
const OTHER_NAMES: Record<string, string> = {
  uk: 'GB',
  'great britain': 'GB',
  england: 'GB',
  scotland: 'GB',
  wales: 'GB',
  'northern ireland': 'GB',
  uae: 'AE',
  'united states of america': 'US',
  turkey: 'TR',
  'czech republic': 'CZ',
  'hong kong': 'HK',
  macao: 'MO',
  macau: 'MO',
  'the netherlands': 'NL',
  holland: 'NL',
  deutschland: 'DE',
  korea: 'KR',
  palestine: 'PS',
  'ivory coast': 'CI',
  'viet nam': 'VN',
  'russian federation': 'RU',
};

let names: Map<string, string> | undefined;
/** Built on first use: a form without a city search never needs it. */
function countryNames(): Map<string, string> {
  if (names) return names;
  const inEnglish = new Intl.DisplayNames('en', { type: 'region' });
  names = new Map(Object.entries(OTHER_NAMES));
  for (const code of THREE_TO_TWO.values()) names.set(plain(inEnglish.of(code) ?? ''), code);
  return names;
}

/** A country as its two letters, from its two or three letters or its English name; else as it was. */
function country(text: string): string {
  const key = plain(text);
  if (/^[a-z]{2}$/.test(key) && key !== 'uk') return key.toUpperCase();
  return THREE_TO_TWO.get(key) ?? countryNames().get(key) ?? key;
}

/** States and provinces that city searches shorten. */
const STATES = new Map(
  `
  AL Alabama, AK Alaska, AZ Arizona, AR Arkansas, CA California, CO Colorado, CT Connecticut, DE
  Delaware, DC District of Columbia, FL Florida, GA Georgia, HI Hawaii, ID Idaho, IL Illinois,
  IN Indiana, IA Iowa, KS Kansas, KY Kentucky, LA Louisiana, ME Maine, MD Maryland, MA
  Massachusetts, MI Michigan, MN Minnesota, MS Mississippi, MO Missouri, MT Montana, NE
  Nebraska, NV Nevada, NH New Hampshire, NJ New Jersey, NM New Mexico, NY New York, NC North
  Carolina, ND North Dakota, OH Ohio, OK Oklahoma, OR Oregon, PA Pennsylvania, RI Rhode Island,
  SC South Carolina, SD South Dakota, TN Tennessee, TX Texas, UT Utah, VT Vermont, VA Virginia,
  WA Washington, WV West Virginia, WI Wisconsin, WY Wyoming, AB Alberta, BC British Columbia, MB
  Manitoba, NB New Brunswick, NL Newfoundland and Labrador, NS Nova Scotia, NT Northwest
  Territories, NU Nunavut, ON Ontario, PE Prince Edward Island, QC Quebec, SK Saskatchewan, YT
  Yukon`
    .trim()
    .split(/,\s+/)
    .map((state) => [plain(state.slice(2)), state.slice(0, 2).toLowerCase()]),
);
const state = (text: string) => STATES.get(plain(text)) ?? plain(text);

export interface City {
  city: string;
  region: string | null;
  country: string;
}

/** "City, Country" or "City, Region, Country" taken apart; null when it names no country. */
export function cityFrom(text: string): City | null {
  const parts = text.split(',').map((part) => part.trim());
  if (parts.length < 2) return null;
  return { city: parts[0]!, region: parts.length > 2 ? parts[1]! : null, country: parts.at(-1)! };
}

const withoutCity = (name: string) => plain(name).replace(/ city$/, '');

/** The option that is the user's city, or null when none is, or when it could be one of several. */
export function pickCity(options: string[], wanted: City): string | null {
  const home = country(wanted.country);
  const name = plain(wanted.city);
  const places = options
    .map((option) => ({ option, parts: option.split(',').map((part) => part.trim()) }))
    .filter(({ parts }) => country(parts.at(-1)!) === home)
    // "Berlin, Germany" before "Berlin, Berlin, Stadt, Berlin, DEU"; else in the site's own order.
    .sort((a, b) => a.parts.length - b.parts.length);
  const exact = places.filter(({ parts }) => plain(parts[0]!) === name);
  const named = exact.length
    ? exact
    : places.filter(({ parts }) => withoutCity(parts[0]!) === withoutCity(wanted.city));

  // Elsewhere a region may go by another name ("Bavaria", "Bayern"); here it is another city.
  const regionDecides = home === 'US' || home === 'CA';
  if (wanted.region && (regionDecides || plain(wanted.region) !== name)) {
    const region = state(wanted.region);
    const inRegion = named.find(({ parts }) =>
      parts.slice(1, -1).some((part) => state(part) === region),
    );
    if (inRegion || regionDecides) return inRegion?.option ?? null;
  }
  // A city that names its own region: "São Paulo, BRA", not "São Paulo, Iporanga, São Paulo, BRA".
  const itself = named.find(({ parts }) =>
    parts.slice(1, -1).every((part) => plain(part) === name),
  );
  if (itself) return itself.option;
  // All in one district, they are spellings of one place.
  const districts = new Set(named.map(({ parts }) => plain(parts[1] ?? '')));
  return districts.size === 1 ? named[0]!.option : null;
}

/** The same from a list that may hold countries only: then the user's. */
export const pickHome = (options: string[], wanted: City): string | null =>
  pickCity(options, wanted) ??
  options.find((option) => country(option) === country(wanted.country)) ??
  null;

/**
 * What to type into a city search, the likeliest first: some know "New York" and not "New York City",
 * and Greenhouse's shows only finds that hold the typed words ("London, United Kingdom" hides
 * "London, England, United Kingdom").
 */
export function cityQueries({ city, region, country: land }: City): string[] {
  const short = city.replace(/ city$/i, '');
  const inRegion = region ? [`${short}, ${region}`] : [];
  // So many American cities share a name that the name alone seldom finds a small one.
  const manyAlike = ['US', 'CA'].includes(country(land));
  return [...new Set(manyAlike ? [...inRegion, city, short] : [city, ...inRegion, short])];
}
